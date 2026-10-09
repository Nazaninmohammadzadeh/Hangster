"""The room WebSocket end to end: ASGI app, consumer, channel layer, database."""

import uuid

import pytest
from channels.db import database_sync_to_async
from channels.layers import channel_layers
from channels.testing import WebsocketCommunicator

from apps.games import consumers, rooms
from apps.games.models import GamePlayer
from apps.quizzes.tests.factories import make_quiz
from config.asgi import application

pytestmark = pytest.mark.django_db(transaction=True)

ORIGIN = [(b"origin", b"http://localhost:3000")]


@pytest.fixture(autouse=True)
def _fresh_channel_layer():
    channel_layers.backends.clear()  # one in-memory layer per test (and event loop)
    yield
    channel_layers.backends.clear()


@pytest.fixture
def room(db):
    """A lobby with its host and one guest: (session, host seat, guest seat)."""
    quiz = make_quiz(slug="capitals", questions=3)
    host = rooms.create_room(quiz, user=None, nickname="Naz", avatar="owl")
    guest = rooms.join_room(host.session.room_code, user=None, nickname="Ali", avatar="fox")
    return host.session, host, guest


async def open_socket(session_id) -> WebsocketCommunicator:
    socket = WebsocketCommunicator(application, f"/ws/games/{session_id}/", headers=ORIGIN)
    connected, _ = await socket.connect()
    assert connected
    return socket


async def authed(session_id, token: str) -> tuple[WebsocketCommunicator, dict]:
    socket = await open_socket(session_id)
    await socket.send_json_to(
        {"type": "game.auth", "request_id": "a1", "payload": {"token": token}}
    )
    state = await socket.receive_json_from(timeout=3)
    assert state["type"] == "game.state_sync"
    return socket, state


async def next_state(socket) -> dict:
    event = await socket.receive_json_from(timeout=3)
    assert event["type"] == "game.state_sync", event
    return event


async def closed_with(socket) -> int:
    output = await socket.receive_output(timeout=3)
    assert output["type"] == "websocket.close", output
    return output["code"]


def online_of(state: dict) -> dict[str, bool]:
    return {player["nickname"]: player["online"] for player in state["payload"]["players"]}


async def test_auth_then_state_sync_with_presence(room):
    session, host, _guest = room

    socket, state = await authed(session.pk, host.token)

    assert state["request_id"] == "a1"
    assert state["seq"] == state["payload"]["seq"]
    assert state["payload"]["state"] == "lobby"
    assert state["payload"]["me"]["is_host"] is True
    assert online_of(state) == {"Naz": True, "Ali": False}
    await socket.disconnect()


async def test_everyone_sees_players_come_and_go(room):
    session, host, guest = room
    host_socket, _ = await authed(session.pk, host.token)

    guest_socket, _ = await authed(session.pk, guest.token)
    assert online_of(await next_state(host_socket)) == {"Naz": True, "Ali": True}

    await guest_socket.disconnect()
    assert online_of(await next_state(host_socket)) == {"Naz": True, "Ali": False}

    third = await database_sync_to_async(rooms.join_room)(
        session.room_code, user=None, nickname="Sara", avatar="cat"
    )
    assert online_of(await next_state(host_socket)) == {"Naz": True, "Ali": False, "Sara": False}
    assert third.player.connections == 0
    await host_socket.disconnect()

    host_player = await database_sync_to_async(GamePlayer.objects.get)(pk=host.player.pk)
    assert host_player.connections == 0


async def test_start_reaches_every_player_at_once(room):
    session, host, guest = room
    host_socket, _ = await authed(session.pk, host.token)
    guest_socket, _ = await authed(session.pk, guest.token)
    await next_state(host_socket)  # the guest came online

    await database_sync_to_async(rooms.start_room)(session.pk, host.player)

    for socket in (host_socket, guest_socket):
        state = await next_state(socket)
        assert state["payload"]["state"] == "countdown"
        assert state["payload"]["room"]["countdown_ends_at"].endswith("Z")
    await host_socket.disconnect()
    await guest_socket.disconnect()


async def test_the_room_closing_ends_every_socket(room):
    session, host, guest = room
    guest_socket, _ = await authed(session.pk, guest.token)

    await database_sync_to_async(rooms.leave_room)(session.pk, host.player)

    state = await next_state(guest_socket)
    assert state["payload"]["state"] == "abandoned"
    assert await closed_with(guest_socket) == consumers.CLOSE_GAME_OVER


async def test_a_player_who_left_is_shown_out(room):
    session, _host, guest = room
    socket, _ = await authed(session.pk, guest.token)

    await database_sync_to_async(rooms.leave_room)(session.pk, guest.player)

    assert (await next_state(socket))["payload"]["me"]["left"] is True
    assert await closed_with(socket) == rooms.CLOSE_NOT_ALLOWED
    again = await open_socket(session.pk)
    await again.send_json_to({"type": "game.auth", "payload": {"token": guest.token}})
    assert await closed_with(again) == rooms.CLOSE_NOT_ALLOWED


@pytest.mark.parametrize(
    "message",
    [
        {"type": "game.ping"},  # anything before auth
        {"type": "game.auth", "payload": {"token": "not-a-player"}},
        {"type": "game.auth", "payload": {}},
    ],
)
async def test_unauthenticated_sockets_are_closed(room, message):
    session, _host, _guest = room
    socket = await open_socket(session.pk)

    await socket.send_json_to(message)

    assert await closed_with(socket) == rooms.CLOSE_NOT_AUTHENTICATED


async def test_unknown_games_are_closed_4404(room):
    _session, host, _guest = room
    socket = await open_socket(uuid.uuid4())

    await socket.send_json_to({"type": "game.auth", "payload": {"token": host.token}})

    assert await closed_with(socket) == rooms.CLOSE_NOT_FOUND


async def test_silent_sockets_are_closed_after_the_auth_timeout(room, monkeypatch):
    monkeypatch.setattr(consumers, "AUTH_TIMEOUT_SECONDS", 0.05)
    session, _host, _guest = room
    socket = await open_socket(session.pk)

    assert await closed_with(socket) == rooms.CLOSE_NOT_AUTHENTICATED


async def test_ping_pong_and_protocol_errors(room):
    session, host, _guest = room
    socket, _ = await authed(session.pk, host.token)

    await socket.send_json_to({"type": "game.ping", "request_id": "p1"})
    pong = await socket.receive_json_from(timeout=3)
    assert (pong["type"], pong["request_id"]) == ("game.pong", "p1")
    assert pong["payload"]["server_time"].endswith("Z")

    await socket.send_json_to({"type": "answer.submit", "request_id": "x"})
    error = await socket.receive_json_from(timeout=3)
    assert (error["type"], error["payload"]["code"]) == ("game.error", "unknown_type")
    await socket.disconnect()


async def test_a_crashed_socket_still_takes_its_player_offline(room, monkeypatch):
    session, host, _guest = room
    host_socket, _ = await authed(session.pk, host.token)

    def broken_state(player_id):
        raise RuntimeError("simulated failure while building the state")

    monkeypatch.setattr(consumers, "_state_for", broken_state)
    await database_sync_to_async(rooms.join_room)(
        session.room_code, user=None, nickname="Sara", avatar="cat"
    )  # the broadcast makes the host's consumer fail

    with pytest.raises(RuntimeError, match="simulated failure"):
        await host_socket.receive_output(timeout=3)
    player = await database_sync_to_async(GamePlayer.objects.get)(pk=host.player.pk)
    assert player.connections == 0
