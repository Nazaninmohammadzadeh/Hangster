"""
Server clock helpers.

The server clock is the only authority for game timing. Clients estimate their
offset from `server_time` values and never use the device clock as truth.
"""

from datetime import UTC, datetime


def utc_now() -> datetime:
    return datetime.now(UTC)


def to_iso(value: datetime) -> str:
    """ISO-8601 UTC with millisecond precision and a `Z` suffix."""
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def server_now_iso() -> str:
    return to_iso(utc_now())
