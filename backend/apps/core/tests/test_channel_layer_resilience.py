"""
Regression tests: the Redis channel layer must survive Redis dropping its
connections (restart / failover) without the application being restarted.

Redis dropping every pooled connection is simulated with CLIENT KILL against
the real Redis from docker-compose, scoped by client name so nothing else is
affected.
"""

import asyncio
import uuid

import pytest
import redis.asyncio as aioredis
from channels_redis.core import RedisChannelLayer
from django.conf import settings
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError

from config.redis_options import async_connection_options


async def _kill_connections(client_name: str) -> int:
    admin = aioredis.from_url(settings.REDIS_URL)
    try:
        killed = 0
        for client in await admin.client_list():
            if client.get("name") == client_name:
                killed += await admin.client_kill_filter(_id=client["id"])
        return killed
    finally:
        await admin.aclose()


def _layer(client_name: str, **options) -> RedisChannelLayer:
    return RedisChannelLayer(
        hosts=[{"address": settings.REDIS_URL, "client_name": client_name, **options}],
        prefix=f"test-{client_name}",
    )


async def _round_trip(layer: RedisChannelLayer, channel: str, message_type: str) -> None:
    await layer.send(channel, {"type": message_type})
    assert (await layer.receive(channel))["type"] == message_type


async def test_configured_layer_recovers_after_redis_drops_connections():
    client_name = f"hangster-test-{uuid.uuid4().hex[:8]}"
    layer = _layer(client_name, **async_connection_options())
    channel = await layer.new_channel()
    try:
        await _round_trip(layer, channel, "before.drop")

        assert await _kill_connections(client_name) > 0

        await _round_trip(layer, channel, "after.drop")  # must not raise
    finally:
        await layer.flush()


async def test_default_options_fail_after_redis_drops_connections():
    """Documents the original bug the options above fix."""
    client_name = f"hangster-test-{uuid.uuid4().hex[:8]}"
    layer = _layer(client_name)
    channel = await layer.new_channel()
    try:
        await _round_trip(layer, channel, "before.drop")
        assert await _kill_connections(client_name) > 0

        with pytest.raises(RedisConnectionError):
            await layer.send(channel, {"type": "after.drop"})
    finally:
        await layer.flush()


def test_socket_timeout_outlasts_the_blocking_receive():
    assert async_connection_options()["socket_timeout"] > RedisChannelLayer.brpop_timeout


async def test_an_idle_consumer_keeps_waiting_for_messages():
    """Regression: idle consumers died with redis TimeoutError (1011) after a few waits."""
    client_name = f"hangster-test-{uuid.uuid4().hex[:8]}"
    layer = _layer(client_name, **async_connection_options())
    layer.brpop_timeout = 1  # several blocking waits within the test
    channel = await layer.new_channel()
    try:
        receive = asyncio.ensure_future(layer.receive(channel))
        done, _ = await asyncio.wait({receive}, timeout=5)
        assert not done, receive.exception() if done else None
        await layer.send(channel, {"type": "late.message"})
        assert (await asyncio.wait_for(receive, timeout=5))["type"] == "late.message"
    finally:
        await layer.flush()


async def test_a_socket_timeout_within_the_blocking_wait_kills_idle_consumers():
    """Documents the bug: redis-py 8 defaults to a 5 s socket timeout = channels' 5 s wait."""
    client_name = f"hangster-test-{uuid.uuid4().hex[:8]}"
    layer = _layer(client_name, **{**async_connection_options(), "socket_timeout": 0.5})
    layer.brpop_timeout = 1
    channel = await layer.new_channel()
    try:
        with pytest.raises(RedisTimeoutError):
            await asyncio.wait_for(layer.receive(channel), timeout=15)
    finally:
        await layer.flush()
