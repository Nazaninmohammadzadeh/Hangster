"""
Fan-out of game changes to WebSocket clients (docs/realtime-protocol.md).

The database is the source of truth: services commit a change, then tell the
room's channel-layer group. Each connected consumer reacts by sending its own
player the current state (`game.state_sync`), so a client that misses a message
is corrected by the next one or by the state it gets when it reconnects.
"""

import logging
from uuid import UUID

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction

logger = logging.getLogger(__name__)


def group_name(session_id: UUID | str) -> str:
    return f"game.{session_id}"


def announce_change(session_id: UUID | str, *, skip_channel: str | None = None) -> None:
    """After the current transaction commits, ask the room's sockets to resync their players."""

    def send() -> None:
        try:
            async_to_sync(get_channel_layer().group_send)(
                group_name(session_id), {"type": "game.changed", "skip": skip_channel}
            )
        except Exception:
            # The change is committed; clients catch up when they reconnect or poll.
            logger.warning("Could not announce a change of game %s", session_id, exc_info=True)

    transaction.on_commit(send)
