"""
Realtime (WebSocket) message envelope shared by every consumer.

Server -> client events:
    {"v": 1, "type": "<domain>.<event>", "ts": "<UTC ISO>", "payload": {...},
     "request_id": "<echoed client id, optional>", "seq": <int, optional>}

Client -> server commands:
    {"type": "<domain>.<command>", "request_id": "<optional str>", "payload": {...}}

See docs/realtime-protocol.md for the full specification.
"""

from typing import Any

from apps.core.clock import server_now_iso

PROTOCOL_VERSION = 1
MAX_REQUEST_ID_LENGTH = 64


def build_event(
    event_type: str,
    payload: dict[str, Any] | None = None,
    *,
    request_id: str | None = None,
    seq: int | None = None,
) -> dict[str, Any]:
    event: dict[str, Any] = {
        "v": PROTOCOL_VERSION,
        "type": event_type,
        "ts": server_now_iso(),
        "payload": payload or {},
    }
    if request_id is not None:
        event["request_id"] = request_id
    if seq is not None:
        event["seq"] = seq
    return event


def build_error(
    domain: str, code: str, message: str, *, request_id: str | None = None
) -> dict[str, Any]:
    return build_event(f"{domain}.error", {"code": code, "message": message}, request_id=request_id)


def is_valid_request_id(value: Any) -> bool:
    return value is None or (isinstance(value, str) and 0 < len(value) <= MAX_REQUEST_ID_LENGTH)
