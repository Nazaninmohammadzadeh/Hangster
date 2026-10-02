"""Helpers shared by the test suites of several apps."""

from typing import Any

from rest_framework.settings import api_settings


def throttle_rates(**overrides: str) -> dict[str, Any]:
    """`override_settings(**throttle_rates(auth_login="3/min"))` tightens one scope."""
    return {
        "REST_FRAMEWORK": {
            **api_settings.user_settings,
            "DEFAULT_THROTTLE_RATES": {
                **api_settings.user_settings["DEFAULT_THROTTLE_RATES"],
                **overrides,
            },
        }
    }
