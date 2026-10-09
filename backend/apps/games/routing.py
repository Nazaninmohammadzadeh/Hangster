from django.urls import path

from apps.games.consumers import GameConsumer

websocket_urlpatterns = [
    path("ws/games/<uuid:session_id>/", GameConsumer.as_asgi()),
]
