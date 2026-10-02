"""
Dependency health checks: PostgreSQL, Redis and the Channels layer.

Each check runs with a timeout and reports latency; checks run concurrently so
the endpoint stays fast even when a dependency is down.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import redis.asyncio as aioredis
from asgiref.sync import sync_to_async
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import connection

logger = logging.getLogger(__name__)

CHECK_TIMEOUT_SECONDS = 3.0


@dataclass(frozen=True, slots=True)
class CheckResult:
    name: str
    ok: bool
    latency_ms: float
    error: str | None = None

    def as_dict(self, *, expose_errors: bool) -> dict[str, object]:
        data: dict[str, object] = {
            "status": "ok" if self.ok else "error",
            "latency_ms": round(self.latency_ms, 1),
        }
        if not self.ok:
            # Never leak connection strings or internals outside development.
            data["error"] = self.error if expose_errors else "unavailable"
        return data


def _query_database() -> None:
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    finally:
        # Runs in a worker thread: close explicitly so no connection leaks.
        connection.close()


async def check_database() -> None:
    await sync_to_async(_query_database, thread_sensitive=False)()


async def check_redis() -> None:
    client = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2)
    try:
        if not await client.ping():
            raise RuntimeError("Redis PING returned a falsy response")
    finally:
        await client.aclose()


async def check_channel_layer() -> None:
    """Send a message to a fresh channel and read it back (full round trip)."""
    layer = get_channel_layer()
    if layer is None:
        raise RuntimeError("No channel layer configured")
    channel = await layer.new_channel()
    await layer.send(channel, {"type": "health.check"})
    message = await layer.receive(channel)
    if message.get("type") != "health.check":
        raise RuntimeError("Channel layer returned an unexpected message")


async def _run_check(name: str, check: Callable[[], Awaitable[None]]) -> CheckResult:
    started = time.perf_counter()
    try:
        await asyncio.wait_for(check(), timeout=CHECK_TIMEOUT_SECONDS)
    except TimeoutError:
        error = f"timed out after {CHECK_TIMEOUT_SECONDS:.0f}s"
        logger.warning("Health check %s failed: %s", name, error)
        return CheckResult(name, False, (time.perf_counter() - started) * 1000, error)
    except Exception as exc:
        logger.warning("Health check %s failed: %s", name, exc)
        error = f"{type(exc).__name__}: {exc}"
        return CheckResult(name, False, (time.perf_counter() - started) * 1000, error)
    return CheckResult(name, True, (time.perf_counter() - started) * 1000)


async def run_health_checks() -> list[CheckResult]:
    checks: dict[str, Callable[[], Awaitable[None]]] = {
        "database": check_database,
        "redis": check_redis,
        "channel_layer": check_channel_layer,
    }
    return list(await asyncio.gather(*(_run_check(n, c) for n, c in checks.items())))
