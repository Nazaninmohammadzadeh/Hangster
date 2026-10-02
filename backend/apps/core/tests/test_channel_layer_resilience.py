"""
Regression tests: the Redis channel layer must survive Redis dropping its
connections (restart / failover) without the application being restarted.

Redis dropping every pooled connection is simulated with CLIENT KILL against
the real Redis from docker-compose, scoped by client name so nothing else is
affected.
"""

import uuid

import pytest
import redis.asyncio as aioredis
from channels_redis.core import RedisChannelLayer
from django.conf import settings
from redis.exceptions import ConnectionError as RedisConnectionError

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
