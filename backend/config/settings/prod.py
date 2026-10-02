"""
Production settings.

Every value that differs per deployment comes from the environment. Missing
required variables (secret key, hosts, database, Redis) fail loudly at startup.
"""

from .base import *  # noqa: F403
from .base import env

DEBUG = False
APP_ENVIRONMENT = env("APP_ENVIRONMENT", default="production")

ALLOWED_HOSTS = env.list("ALLOWED_HOSTS")
WS_ALLOWED_ORIGINS = env.list("WS_ALLOWED_ORIGINS")

# TLS is terminated by the load balancer / reverse proxy.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=60 * 60 * 24 * 30)
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = False
SECURE_CONTENT_TYPE_NOSNIFF = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
X_FRAME_OPTIONS = "DENY"
