"""
ASGI entrypoint: HTTP (Django) and WebSockets (Channels) in one application.

Production servers (Daphne/Uvicorn) import `config.asgi:application`.
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")

# Set up Django (settings, app registry) before importing consumers/models.
django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from channels.security.websocket import OriginValidator  # noqa: E402
from django.conf import settings  # noqa: E402

from config.routing import websocket_urlpatterns  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        # Browsers send an Origin header on WebSocket handshakes; rejecting
        # unknown origins prevents cross-site WebSocket hijacking.
        "websocket": OriginValidator(
            URLRouter(websocket_urlpatterns),
            settings.WS_ALLOWED_ORIGINS,
        ),
    }
)
