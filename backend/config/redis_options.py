"""
Redis connection options shared by the Channels layer (async) and the cache (sync).

redis-py defaults to zero retries and no connection health checks, so after a
Redis restart or failover every pooled connection is dead and the first command
on each one fails ("Connection closed by server"). These options make pooled
connections self-healing:

- health_check_interval: PING a connection that sat idle longer than this
  before reusing it, replacing it if Redis dropped it meanwhile;
- retry / retry_on_error: on a connection error, reconnect and retry a few
  times with a short exponential backoff instead of failing the operation.
"""

from typing import Any

from redis.asyncio.retry import Retry as AsyncRetry
from redis.backoff import ExponentialBackoff
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError
from redis.retry import Retry

HEALTH_CHECK_INTERVAL_SECONDS = 15
RETRIES = 3
RETRYABLE_ERRORS = [RedisConnectionError, RedisTimeoutError]


def _backoff() -> ExponentialBackoff:
    return ExponentialBackoff(cap=1.0, base=0.05)


def _common_options() -> dict[str, Any]:
    return {
        "health_check_interval": HEALTH_CHECK_INTERVAL_SECONDS,
        "socket_keepalive": True,
        "retry_on_error": list(RETRYABLE_ERRORS),
    }


def async_connection_options() -> dict[str, Any]:
    """For redis.asyncio pools (channels_redis)."""
    return {**_common_options(), "retry": AsyncRetry(_backoff(), RETRIES)}


def sync_connection_options() -> dict[str, Any]:
    """For synchronous redis pools (Django's RedisCache)."""
    return {**_common_options(), "retry": Retry(_backoff(), RETRIES)}
