"""
Settings for the automated test suite (pytest).

Tests run against the real PostgreSQL from docker-compose (pytest-django
creates a separate `test_<name>` database) so behaviour matches production.
The channel layer is in-memory so WebSocket tests are isolated and fast;
Redis itself is exercised by the health-check tests.
"""

import os

# Tests must never depend on a developer's secret; provide a throwaway key.
os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-insecure-secret-key")

from .base import *  # noqa: F403

DEBUG = False
APP_ENVIRONMENT = "test"

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

WS_ALLOWED_ORIGINS = ["*"]
