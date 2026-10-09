"""
Settings shared by every environment.

Environment-specific modules (dev, test, prod) import from here and override.
All configuration comes from environment variables (12-factor); `backend/.env`
is read for local development only and never overrides real env vars.
"""

from datetime import timedelta
from pathlib import Path

import environ

from config.redis_options import async_connection_options, sync_connection_options

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

APP_NAME = "hangster-backend"
APP_VERSION = env("APP_VERSION", default="0.1.0")
APP_ENVIRONMENT = env("APP_ENVIRONMENT", default="development")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=[])

# ---------------------------------------------------------------------------
# Applications
# ---------------------------------------------------------------------------
INSTALLED_APPS = [
    # Daphne must come first: it replaces `runserver` with an ASGI server so
    # HTTP and WebSockets are served by the same process in development.
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "rest_framework",
    "corsheaders",
    "channels",
    # Hangster
    "apps.core",
    "apps.accounts",
    "apps.quizzes",
    "apps.games",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# ---------------------------------------------------------------------------
# Data stores
# ---------------------------------------------------------------------------
DATABASES = {"default": env.db("DATABASE_URL")}
# Persistent connections are unsafe under ASGI without pooling; keep 0 until
# psycopg connection pooling is introduced (see docs/decisions.md).
DATABASES["default"]["CONN_MAX_AGE"] = 0
# Fail fast when PostgreSQL is unreachable instead of waiting for the OS TCP
# timeout (~21 s on Windows), which would tie up request/health-check threads.
DATABASES["default"].setdefault("OPTIONS", {})["connect_timeout"] = env.int(
    "DB_CONNECT_TIMEOUT", default=5
)

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REDIS_URL = env("REDIS_URL")

# Both pools heal themselves after Redis restarts/failovers (config/redis_options.py).
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
        "OPTIONS": sync_connection_options(),
    }
}

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [{"address": REDIS_URL, **async_connection_options()}]},
    }
}

# Origins allowed to open WebSocket connections (see config/asgi.py).
WS_ALLOWED_ORIGINS = env.list("WS_ALLOWED_ORIGINS", default=[])

# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
AUTH_USER_MODEL = "accounts.User"

# Sign in with email or username (also used by the Django admin login form).
AUTHENTICATION_BACKENDS = ["apps.accounts.backends.EmailOrUsernameModelBackend"]

# Argon2id first (Django's recommendation); the others still verify old hashes.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.ScryptPasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Access tokens are short-lived JWTs; refresh tokens rotate on every use and
# are stored hashed (apps/accounts). The signing key must differ from
# DJANGO_SECRET_KEY so either can be rotated independently.
JWT_SIGNING_KEY = env("JWT_SIGNING_KEY")
JWT_ALGORITHM = "HS256"
JWT_ISSUER = "hangster"
JWT_ACCESS_TOKEN_LIFETIME = timedelta(
    seconds=env.int("JWT_ACCESS_TOKEN_LIFETIME_SECONDS", default=15 * 60)
)
JWT_REFRESH_TOKEN_LIFETIME = timedelta(days=env.int("JWT_REFRESH_TOKEN_LIFETIME_DAYS", default=30))

# Password reset links point at the web app and expire after one hour.
FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:3000").rstrip("/")
PASSWORD_RESET_TIMEOUT = 60 * 60

# ---------------------------------------------------------------------------
# Email (Django 6.1 MAILERS). Development prints readable emails to the
# console; production sends via SMTP (prod.py); tests use the locmem outbox.
# ---------------------------------------------------------------------------
MAILERS = {
    "default": {"BACKEND": "apps.core.mail.ReadableConsoleEmailBackend"},
}
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="Hangster <no-reply@hangster.local>")

# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.JWTAuthentication"],
    # Secure by default: public endpoints must opt in with AllowAny.
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_PAGINATION_CLASS": "apps.core.api.StandardPagination",
    "PAGE_SIZE": 20,
    "EXCEPTION_HANDLER": "apps.core.api.exception_handler",
    "DEFAULT_THROTTLE_RATES": {
        "auth_login": env("THROTTLE_AUTH_LOGIN", default="10/min"),
        "auth_register": env("THROTTLE_AUTH_REGISTER", default="20/hour"),
        "auth_refresh": env("THROTTLE_AUTH_REFRESH", default="60/min"),
        "password_reset": env("THROTTLE_PASSWORD_RESET", default="5/hour"),
        "catalog_search": env("THROTTLE_CATALOG_SEARCH", default="120/min"),
        "game_start": env("THROTTLE_GAME_START", default="30/min"),
        "game_join": env("THROTTLE_GAME_JOIN", default="20/min"),
        "game_action": env("THROTTLE_GAME_ACTION", default="240/min"),
    },
    # Number of trusted reverse proxies in front of Django (for client IPs).
    "NUM_PROXIES": env.int("NUM_PROXIES", default=None),
}

# ---------------------------------------------------------------------------
# CORS / CSRF (browser clients)
# ---------------------------------------------------------------------------
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
CORS_URLS_REGEX = r"^/api/.*$"

# ---------------------------------------------------------------------------
# I18N / time — timestamps are always stored in UTC.
# ---------------------------------------------------------------------------
LANGUAGE_CODE = "en"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# ---------------------------------------------------------------------------
# Static files
# ---------------------------------------------------------------------------
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
LOG_LEVEL = env("LOG_LEVEL", default="INFO")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "default": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"},
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "default"},
    },
    "root": {"handlers": ["console"], "level": LOG_LEVEL},
    "loggers": {
        "django": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
        "apps": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
    },
}
