"""All WebSocket routes. Each app exposes its own `websocket_urlpatterns`."""

from django.urls import re_path

from apps.core.consumers import NotFoundConsumer
from apps.core.routing import websocket_urlpatterns as core_websocket_urlpatterns
from apps.games.routing import websocket_urlpatterns as game_websocket_urlpatterns

websocket_urlpatterns = [
    *core_websocket_urlpatterns,
    *game_websocket_urlpatterns,
    # Must stay last: unknown paths are closed cleanly instead of raising.
    re_path(r"^.*$", NotFoundConsumer.as_asgi()),
]
