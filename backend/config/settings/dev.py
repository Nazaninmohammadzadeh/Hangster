"""Local development settings."""

from .base import *  # noqa: F403
from .base import env

DEBUG = env.bool("DJANGO_DEBUG", default=True)
APP_ENVIRONMENT = "development"

# Phones and other devices on the developer's LAN call the API from origins
# like http://192.168.1.20:8081 (Expo web) or :3000 (Next.js). Allow localhost
# and private network ranges on any port — development only.
CORS_ALLOWED_ORIGIN_REGEXES = [
    r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
    r"^http://192\.168\.\d{1,3}\.\d{1,3}(:\d+)?$",
    r"^http://10\.\d{1,3}\.\d{1,3}\.\d{1,3}(:\d+)?$",
    r"^http://172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}(:\d+)?$",
]

WS_ALLOWED_ORIGINS = env.list("WS_ALLOWED_ORIGINS", default=["*"])
