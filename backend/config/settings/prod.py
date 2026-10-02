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

# Public web app URL used in emails (password reset links).
FRONTEND_URL = env("FRONTEND_URL").rstrip("/")

# Transactional email via SMTP. These credentials come from the email provider
# chosen at deployment time and live only in the platform's secret manager.
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL")
MAILERS = {
    "default": {
        "BACKEND": "django.core.mail.backends.smtp.EmailBackend",
        "OPTIONS": {
            "host": env("EMAIL_HOST"),
            "port": env.int("EMAIL_PORT", default=587),
            "username": env("EMAIL_HOST_USER"),
            "password": env("EMAIL_HOST_PASSWORD"),
            "use_tls": env.bool("EMAIL_USE_TLS", default=True),
            "timeout": 10,
        },
    },
}
