"""
Settings for the automated test suite (pytest).

Tests run against the real PostgreSQL from docker-compose (pytest-django
creates a separate `test_<name>` database) so behaviour matches production.
The channel layer is in-memory so WebSocket tests are isolated and fast;
Redis itself is exercised by the health-check and resilience tests.
"""

import os

# Tests must never depend on a developer's secrets; provide throwaway keys.
os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-insecure-secret-key")
os.environ.setdefault("JWT_SIGNING_KEY", "test-only-insecure-jwt-signing-key-0123456789")

from datetime import timedelta

from .base import *  # noqa: F403
from .base import REST_FRAMEWORK

DEBUG = False
APP_ENVIRONMENT = "test"

# Behaviour under test must not depend on a developer's local backend/.env
# (e.g. a short token lifetime set for a manual test).
JWT_ACCESS_TOKEN_LIFETIME = timedelta(minutes=15)
JWT_REFRESH_TOKEN_LIFETIME = timedelta(days=30)
FRONTEND_URL = "http://localhost:3000"
DEFAULT_FROM_EMAIL = "Hangster <no-reply@hangster.local>"

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

MAILERS = {"default": {"BACKEND": "django.core.mail.backends.locmem.EmailBackend"}}

# Generous limits so tests don't trip each other; throttling tests override them.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_RATES": {
        scope: "1000/min" for scope in REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
    },
}

WS_ALLOWED_ORIGINS = ["*"]
