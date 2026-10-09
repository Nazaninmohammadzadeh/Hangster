"""
`/ws/games/<session_id>/` — one socket per player and device (docs/realtime-protocol.md).

1. The client connects, then sends `game.auth {token}` (the player token never goes
   into the URL, so it never lands in access logs). No auth within 10 s → closed 4401.
2. The server marks the player online and sends `game.state_sync`: the whole state as
   this player may see it. Every later change in the room produces another one.
3. Disconnecting marks the player offline. Reconnecting starts again at step 1 and
   gets the current state, so nothing has to be replayed.
"""

import asyncio
import contextlib
import logging
from typing import Any

from channels.db import database_sync_to_async

from apps.core.clock import server_now_iso
from apps.core.consumers import EnvelopeConsumer
from apps.core.protocol import build_event
from apps.games import rooms
from apps.games.models import GamePlayer, GameSession
from apps.games.realtime import group_name
from apps.games.serializers import game_state

logger = logging.getLogger(__name__)

AUTH_TIMEOUT_SECONDS = 10
CLOSE_GAME_OVER = 4410


def _state_for(player_id) -> dict:
    player = GamePlayer.objects.select_related("session").get(pk=player_id)
    return game_state(player.session, player)


def _game_exists(session_id: str) -> bool:
    return GameSession.objects.filter(pk=session_id).exists()


class GameConsumer(EnvelopeConsumer):
    domain = "game"
    player_id = None
    _online = False

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            # A consumer that crashed (e.g. the channel layer failed) never gets
            # `disconnect`; without this its player would stay "online" for ever.
            await self._go_offline()

    async def connect(self) -> None:
        self.session_id = str(self.scope["url_route"]["kwargs"]["session_id"])
        await self.accept()
        self._auth_deadline = asyncio.create_task(self._close_unless_authenticated())

    async def disconnect(self, code: int) -> None:
        self._auth_deadline.cancel()
        await self._go_offline()

    async def _go_offline(self) -> None:
        if not self._online:
            return
        self._online = False
        with contextlib.suppress(Exception):
            await self.channel_layer.group_discard(group_name(self.session_id), self.channel_name)
        await database_sync_to_async(rooms.set_connected)(self.player_id, connected=False)

    async def handle(self, message_type: str, payload: dict[str, Any], request_id: str | None):
        if self.player_id is None:
            token = payload.get("token")
            if message_type != "game.auth" or not isinstance(token, str) or not token:
                await self.close(code=rooms.CLOSE_NOT_AUTHENTICATED)
                return
            await self._authenticate(token, request_id)
            return
        if message_type == "game.ping":
            await self.send_event(
                build_event("game.pong", {"server_time": server_now_iso()}, request_id=request_id)
            )
            return
        await self.send_error("unknown_type", "Unsupported message type.", request_id=request_id)

    async def _authenticate(self, token: str, request_id: str | None) -> None:
        player_id, close_code = await database_sync_to_async(rooms.authenticate_socket)(
            self.session_id, token
        )
        if close_code is not None:
            await self.close(code=close_code)
            return
        self.player_id = player_id
        self._auth_deadline.cancel()
        try:
            await self.channel_layer.group_add(group_name(self.session_id), self.channel_name)
        except Exception:
            # Without the layer this socket misses live updates; the client resyncs on reconnect.
            logger.warning("Could not join the group of game %s", self.session_id, exc_info=True)
            await self.send_error(
                "channel_layer_unavailable",
                "Live updates are unavailable right now.",
                request_id=request_id,
            )
        # Everyone else hears about the new connection; this socket gets the state directly.
        await database_sync_to_async(rooms.set_connected)(
            player_id, connected=True, skip_channel=self.channel_name
        )
        self._online = True
        await self._send_state(request_id=request_id)

    async def game_changed(self, event: dict[str, Any]) -> None:
        if self.player_id is None or event.get("skip") == self.channel_name:
            return
        await self._send_state()

    async def _send_state(self, *, request_id: str | None = None) -> None:
        state = await database_sync_to_async(_state_for)(self.player_id)
        await self.send_event(
            build_event("game.state_sync", state, request_id=request_id, seq=state["seq"])
        )
        if state["me"]["left"]:
            await self.close(code=rooms.CLOSE_NOT_ALLOWED)
        elif state["state"] in ("finished", "abandoned", "cancelled"):
            await self.close(code=CLOSE_GAME_OVER)

    async def _close_unless_authenticated(self) -> None:
        await asyncio.sleep(AUTH_TIMEOUT_SECONDS)
        if self.player_id is None:
            exists = await database_sync_to_async(_game_exists)(self.session_id)
            await self.close(
                code=rooms.CLOSE_NOT_AUTHENTICATED if exists else rooms.CLOSE_NOT_FOUND
            )
