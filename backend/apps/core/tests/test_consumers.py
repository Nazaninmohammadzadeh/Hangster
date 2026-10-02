import json

import pytest
from channels.layers import InMemoryChannelLayer
from channels.routing import URLRouter
from channels.security.websocket import OriginValidator
from channels.testing import WebsocketCommunicator

from config.asgi import application
from config.routing import websocket_urlpatterns

ORIGIN = [(b"origin", b"http://localhost:3000")]


@pytest.fixture
async def socket():
    communicator = WebsocketCommunicator(application, "/ws/health/", headers=ORIGIN)
    connected, _ = await communicator.connect()
    assert connected
    hello = await communicator.receive_json_from()
    assert hello["type"] == "health.hello"
    yield communicator
    await communicator.disconnect()


async def test_connect_sends_versioned_hello_with_server_time():
    communicator = WebsocketCommunicator(application, "/ws/health/", headers=ORIGIN)
    connected, _ = await communicator.connect()
    assert connected

    hello = await communicator.receive_json_from()

    assert hello["v"] == 1
    assert hello["type"] == "health.hello"
    assert hello["payload"]["server_time"].endswith("Z")
    assert hello["payload"]["protocol_version"] == 1
    await communicator.disconnect()


async def test_ping_round_trips_through_channel_layer(socket):
    await socket.send_json_to({"type": "health.ping", "request_id": "req-1"})

    pong = await socket.receive_json_from()

    assert pong["type"] == "health.pong"
    assert pong["request_id"] == "req-1"
    assert pong["payload"]["server_time"].endswith("Z")


async def test_invalid_json_returns_error_and_keeps_socket_open(socket):
    await socket.send_to(text_data="{not json")

    error = await socket.receive_json_from()
    assert error["type"] == "health.error"
    assert error["payload"]["code"] == "invalid_json"

    await socket.send_json_to({"type": "health.ping", "request_id": "after-error"})
    assert (await socket.receive_json_from())["request_id"] == "after-error"


async def test_non_object_message_is_rejected(socket):
    await socket.send_to(text_data=json.dumps(["health.ping"]))

    error = await socket.receive_json_from()
    assert error["payload"]["code"] == "invalid_message"


async def test_unknown_message_type_is_rejected(socket):
    await socket.send_json_to({"type": "game.start", "request_id": "x"})

    error = await socket.receive_json_from()
    assert error["payload"]["code"] == "unknown_type"
    assert error["request_id"] == "x"


async def test_oversized_request_id_is_rejected(socket):
    await socket.send_json_to({"type": "health.ping", "request_id": "x" * 65})

    error = await socket.receive_json_from()
    assert error["payload"]["code"] == "invalid_request_id"


async def test_channel_layer_failure_is_reported_without_closing_socket(socket, monkeypatch):
    async def broken_send(self, channel, message):
        raise ConnectionError("redis is down")

    monkeypatch.setattr(InMemoryChannelLayer, "send", broken_send)
    await socket.send_json_to({"type": "health.ping", "request_id": "while-down"})

    error = await socket.receive_json_from()
    assert error["type"] == "health.error"
    assert error["payload"]["code"] == "channel_layer_unavailable"
    assert error["request_id"] == "while-down"

    monkeypatch.undo()
    await socket.send_json_to({"type": "health.ping", "request_id": "recovered"})
    assert (await socket.receive_json_from())["type"] == "health.pong"


async def test_unknown_path_is_closed_with_not_found_code():
    communicator = WebsocketCommunicator(application, "/ws/does-not-exist/", headers=ORIGIN)

    connected, _ = await communicator.connect()
    assert connected  # accepted only so the client receives a readable close code

    closed = await communicator.receive_output()
    assert closed == {"type": "websocket.close", "code": 4404}


async def test_disallowed_origin_is_rejected():
    restricted = OriginValidator(URLRouter(websocket_urlpatterns), ["http://allowed.example"])
    communicator = WebsocketCommunicator(
        restricted, "/ws/health/", headers=[(b"origin", b"http://evil.example")]
    )

    connected, _ = await communicator.connect()

    assert not connected


async def test_allowed_origin_is_accepted():
    restricted = OriginValidator(URLRouter(websocket_urlpatterns), ["http://allowed.example"])
    communicator = WebsocketCommunicator(
        restricted, "/ws/health/", headers=[(b"origin", b"http://allowed.example")]
    )

    connected, _ = await communicator.connect()

    assert connected
    await communicator.disconnect()
