"""
WebSocket consumers shared by every app.

`EnvelopeConsumer` parses and validates client commands (docs/realtime-protocol.md)
and answers protocol errors with `<domain>.error` events instead of closing.
`HealthConsumer` proves the whole realtime path works on a real device:
client -> ASGI server -> Channels consumer -> channel layer (Redis) -> client.
It also gives clients a `server_time` sample for clock-offset estimation.
"""

import json
import logging
from typing import Any

from channels.generic.websocket import AsyncWebsocketConsumer

from apps.core.clock import server_now_iso
from apps.core.protocol import (
    PROTOCOL_VERSION,
    build_error,
    build_event,
    is_valid_request_id,
)

logger = logging.getLogger(__name__)

# Application close code for "no such endpoint" (4000-4999 are app-defined).
CLOSE_CODE_NOT_FOUND = 4404


class EnvelopeConsumer(AsyncWebsocketConsumer):
    """Validates the command envelope, then calls `handle(type, payload, request_id)`."""

    domain = "core"

    async def receive(self, text_data: str | None = None, bytes_data: bytes | None = None) -> None:
        if text_data is None:
            await self.send_error("unsupported_frame", "Binary frames are not supported.")
            return
        try:
            message = json.loads(text_data)
        except json.JSONDecodeError:
            await self.send_error("invalid_json", "Message is not valid JSON.")
            return
        if not isinstance(message, dict) or not isinstance(message.get("payload", {}), dict):
            await self.send_error("invalid_message", "Message must be a JSON object.")
            return

        request_id = message.get("request_id")
        if not is_valid_request_id(request_id):
            await self.send_error("invalid_request_id", "request_id must be a short string.")
            return
        await self.handle(str(message.get("type", "")), message.get("payload", {}), request_id)

    async def handle(self, message_type: str, payload: dict[str, Any], request_id: str | None):
        await self.send_error("unknown_type", "Unsupported message type.", request_id=request_id)

    async def send_event(self, event: dict[str, Any]) -> None:
        await self.send(text_data=json.dumps(event))

    async def send_error(self, code: str, message: str, *, request_id: str | None = None) -> None:
        await self.send_event(build_error(self.domain, code, message, request_id=request_id))


class HealthConsumer(EnvelopeConsumer):
    domain = "health"

    async def connect(self) -> None:
        await self.accept()
        await self.send_event(
            build_event(
                "health.hello",
                {"server_time": server_now_iso(), "protocol_version": PROTOCOL_VERSION},
            )
        )

    async def handle(self, message_type: str, payload: dict[str, Any], request_id: str | None):
        if message_type != "health.ping":
            await self.send_error(
                "unknown_type", "Unsupported message type.", request_id=request_id
            )
            return

        # Reply via the channel layer so a pong proves the layer round trip too.
        try:
            await self.channel_layer.send(
                self.channel_name, {"type": "health.pong", "request_id": request_id}
            )
        except Exception:
            # Report the outage to the client instead of crashing the socket (1011).
            logger.warning("Channel layer send failed in health socket", exc_info=True)
            await self.send_error(
                "channel_layer_unavailable",
                "The realtime backend is unavailable.",
                request_id=request_id,
            )

    async def health_pong(self, event: dict[str, Any]) -> None:
        await self.send_event(
            build_event(
                "health.pong",
                {"server_time": server_now_iso()},
                request_id=event.get("request_id"),
            )
        )


class NotFoundConsumer(AsyncWebsocketConsumer):
    """
    Closes connections to unknown WebSocket paths with close code 4404.

    Browsers and React Native cannot see the HTTP status of a rejected
    handshake (they only get code 1006), so the socket is accepted and then
    closed with an application code the client can act on (stop retrying).
    """

    async def connect(self) -> None:
        logger.info("Closing WebSocket to unknown path %s", self.scope.get("path"))
        await self.accept()
        await self.close(code=CLOSE_CODE_NOT_FOUND)
