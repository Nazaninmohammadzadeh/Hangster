"""
Health endpoint tests.

These run against the real PostgreSQL and Redis from docker-compose; the
failure cases point at closed ports instead of mocking the clients.
"""

import pytest
from django.test import override_settings

from apps.core import health

pytestmark = pytest.mark.django_db

UNREACHABLE_REDIS = "redis://127.0.0.1:1/0"


def test_liveness_is_ok_without_touching_dependencies(client):
    response = client.get("/api/health/live/")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "hangster-backend"
    assert body["server_time"].endswith("Z")
    assert "no-store" in response["Cache-Control"]


def test_health_reports_every_dependency_ok(client):
    response = client.get("/api/health/")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert set(body["checks"]) == {"database", "redis", "channel_layer"}
    for name, check in body["checks"].items():
        assert check["status"] == "ok", name
        assert check["latency_ms"] >= 0
    assert "no-store" in response["Cache-Control"]


@override_settings(REDIS_URL=UNREACHABLE_REDIS)
def test_health_is_degraded_when_redis_is_unreachable(client):
    response = client.get("/api/health/")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["checks"]["redis"]["status"] == "error"
    assert body["checks"]["database"]["status"] == "ok"


@override_settings(REDIS_URL=UNREACHABLE_REDIS, DEBUG=False)
def test_health_hides_error_details_outside_debug(client):
    body = client.get("/api/health/").json()

    assert body["checks"]["redis"]["error"] == "unavailable"


@override_settings(REDIS_URL=UNREACHABLE_REDIS, DEBUG=True)
def test_health_shows_error_details_in_debug(client):
    body = client.get("/api/health/").json()

    assert body["checks"]["redis"]["error"] != "unavailable"


@override_settings(
    CHANNEL_LAYERS={
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [UNREACHABLE_REDIS]},
        }
    }
)
def test_health_is_degraded_when_channel_layer_is_unreachable(client):
    response = client.get("/api/health/")

    assert response.status_code == 503
    assert response.json()["checks"]["channel_layer"]["status"] == "error"


def test_health_is_degraded_when_database_query_fails(client, monkeypatch):
    def broken_query() -> None:
        raise ConnectionError("database is down")

    monkeypatch.setattr(health, "_query_database", broken_query)

    response = client.get("/api/health/")

    assert response.status_code == 503
    assert response.json()["checks"]["database"]["status"] == "error"


def test_health_rejects_non_get_methods(client):
    assert client.post("/api/health/").status_code == 405
