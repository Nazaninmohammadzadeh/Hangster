"""
`/ws/games/<session_id>/` — one socket per player and device (docs/realtime-protocol.md).

1. The client connects, then sends `game.auth {token}` (the player token never goes
   into the URL, so it never lands in access logs). No auth within 10 s → closed 4401.
2. The server marks the player online and sends `game.state_sync`: the whole state as
   this player may see it. Every later change in the room produces another one; a burst
   of changes (everyone answering at once) is merged into as few syncs as possible.
3. `game.ping` every 20 s keeps the player online (apps.games.presence). Disconnecting
   marks them offline. Reconnecting starts again at step 1 and gets the current state, so
   nothing has to be replayed.
4. Each socket wakes up at the room's next deadline and moves the game on
   (apps.games.live.advance_due) — whoever is first does it, the others find nothing due.
   The deadline in the database, not this timer, decides what happens.
"""

import asyncio
import contextlib
import logging
from datetime import datetime
from typing import Any

from channels.db import database_sync_to_async

from apps.core import clock
from apps.core.consumers import EnvelopeConsumer
from apps.core.protocol import build_event
from apps.games import live, presence, rooms
from apps.games.models import GamePlayer, GameSession
from apps.games.realtime import group_name
from apps.games.serializers import game_state

logger = logging.getLogger(__name__)

AUTH_TIMEOUT_SECONDS = 10
CLOSE_GAME_OVER = 4410
#: Wake up just after a deadline, so the server clock has certainly passed it.
TICK_SLACK_SECONDS = 0.05


def _state_for(player_id) -> tuple[dict, datetime | None]:
    """The player's state and when the room moves on next."""
    player = GamePlayer.objects.select_related("session").get(pk=player_id)
    return game_state(player.session, player), live.deadline(player.session)


def _game_exists(session_id: str) -> bool:
    return GameSession.objects.filter(pk=session_id).exists()


def _socket_gone(channel_name: str, session_id: str) -> None:
    presence.socket_closed(channel_name)
    # Nobody waits for a player who went away: the others may all have answered.
    live.close_if_everyone_answered(session_id)


class GameConsumer(EnvelopeConsumer):
    domain = "game"
    player_id = None
    _online = False
    _auth_deadline: asyncio.Task | None = None
    _tick: asyncio.Task | None = None
    _sync: asyncio.Task | None = None
    _sync_again = False

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            # A consumer that crashed (e.g. the channel layer failed) never gets
            # `disconnect`; without this its socket would count as open until it expires.
            await self._go_offline()

    async def connect(self) -> None:
        self.session_id = str(self.scope["url_route"]["kwargs"]["session_id"])
        await self.accept()
        self._auth_deadline = asyncio.create_task(self._close_unless_authenticated())

    async def disconnect(self, code: int) -> None:
        await self._go_offline()

    async def _go_offline(self) -> None:
        for task in (self._auth_deadline, self._tick, self._sync):
            if task is not None:
                task.cancel()
        if not self._online:
            return
        self._online = False
        with contextlib.suppress(Exception):
            await self.channel_layer.group_discard(group_name(self.session_id), self.channel_name)
        await database_sync_to_async(_socket_gone)(self.channel_name, self.session_id)

    async def handle(self, message_type: str, payload: dict[str, Any], request_id: str | None):
        if self.player_id is None:
            token = payload.get("token")
            if message_type != "game.auth" or not isinstance(token, str) or not token:
                await self.close(code=rooms.CLOSE_NOT_AUTHENTICATED)
                return
            await self._authenticate(token, request_id)
            return
        if message_type == "game.ping":
            try:
                await database_sync_to_async(presence.heartbeat)(self.player_id, self.channel_name)
            except Exception:
                logger.warning("Heartbeat failed for game %s", self.session_id, exc_info=True)
            await self.send_event(
                build_event(
                    "game.pong", {"server_time": clock.server_now_iso()}, request_id=request_id
                )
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
        await database_sync_to_async(presence.socket_opened)(player_id, self.channel_name)
        self._online = True
        await database_sync_to_async(live.advance_due)(self.session_id)  # catch up if overdue
        await self._send_state(request_id=request_id)

    async def game_changed(self, event: dict[str, Any]) -> None:
        if self.player_id is None or event.get("skip") == self.channel_name:
            return
        self._request_sync()

    def _request_sync(self) -> None:
        """Send the current state soon; changes that arrive meanwhile join the same sync."""
        if self._sync is not None and not self._sync.done():
            self._sync_again = True
            return
        self._sync = asyncio.create_task(self._sync_until_current())

    async def _sync_until_current(self) -> None:
        try:
            while True:
                self._sync_again = False
                await self._send_state()
                if not self._sync_again:
                    return
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Could not send the state of game %s", self.session_id)
            await self.close(code=1011)  # the client reconnects and resyncs

    async def _send_state(self, *, request_id: str | None = None) -> None:
        state, next_deadline = await database_sync_to_async(_state_for)(self.player_id)
        await self.send_event(
            build_event("game.state_sync", state, request_id=request_id, seq=state["seq"])
        )
        if state["me"]["left"]:
            await self.close(code=rooms.CLOSE_NOT_ALLOWED)
        elif state["state"] in ("finished", "abandoned", "cancelled"):
            await self.close(code=CLOSE_GAME_OVER)
        else:
            self._wake_up_at(next_deadline)

    def _wake_up_at(self, deadline: datetime | None) -> None:
        if self._tick is not None:
            self._tick.cancel()
            self._tick = None
        if deadline is not None:
            delay = (deadline - clock.utc_now()).total_seconds() + TICK_SLACK_SECONDS
            self._tick = asyncio.create_task(self._move_on_after(max(delay, 0)))

    async def _move_on_after(self, delay: float) -> None:
        await asyncio.sleep(delay)
        try:
            moved = await database_sync_to_async(live.advance_due)(self.session_id)
        except Exception:
            logger.exception("Could not move game %s on", self.session_id)
            return  # the next request or socket that touches the room retries
        if moved:
            # The room hears it through the group too; this also covers a failed layer.
            self._request_sync()

    async def _close_unless_authenticated(self) -> None:
        await asyncio.sleep(AUTH_TIMEOUT_SECONDS)
        if self.player_id is None:
            exists = await database_sync_to_async(_game_exists)(self.session_id)
            await self.close(
                code=rooms.CLOSE_NOT_AUTHENTICATED if exists else rooms.CLOSE_NOT_FOUND
            )
