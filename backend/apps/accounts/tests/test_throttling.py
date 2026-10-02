import pytest
from django.test import override_settings
from rest_framework.settings import api_settings

pytestmark = pytest.mark.django_db


def rates(**overrides):
    return {
        "REST_FRAMEWORK": {
            **api_settings.user_settings,
            "DEFAULT_THROTTLE_RATES": {
                **api_settings.user_settings["DEFAULT_THROTTLE_RATES"],
                **overrides,
            },
        }
    }


def test_login_is_rate_limited_per_client(api_client, user):
    with override_settings(**rates(auth_login="3/min")):
        statuses = [
            api_client.post(
                "/api/auth/login/",
                {"identifier": "nazanin", "password": "wrong-pass-1"},
                format="json",
            ).status_code
            for _ in range(4)
        ]

        assert statuses == [401, 401, 401, 429]
        blocked = api_client.post(
            "/api/auth/login/", {"identifier": "nazanin", "password": "wrong-pass-1"}, format="json"
        )
        error = blocked.json()["error"]
        assert error["code"] == "throttled"
        assert error["retry_after"] > 0
        assert int(blocked["Retry-After"]) > 0


def test_password_reset_requests_are_rate_limited(api_client, user):
    with override_settings(**rates(password_reset="2/hour")):
        statuses = [
            api_client.post(
                "/api/auth/password-reset/", {"email": user.email}, format="json"
            ).status_code
            for _ in range(3)
        ]

    assert statuses == [202, 202, 429]
