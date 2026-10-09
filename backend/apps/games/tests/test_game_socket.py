"""The room WebSocket end to end: ASGI app, consumer, channel layer, database."""

import uuid
from datetime import timedelta

import pytest
from channels.db import database_sync_to_async
from channels.layers import channel_layers
from channels.testing import WebsocketCommunicator

from apps.core import clock
from apps.games import consumers, live, presence, rooms
from apps.games.models import GameConnection, GameQuestion, GameSession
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


async def until(socket, check) -> dict:
    """The first state that passes `check` (syncs of other changes, e.g. presence, are skipped)."""
    while True:
        event = await socket.receive_json_from(timeout=3)
        if event["type"] == "game.state_sync" and check(event["payload"]):
            return event["payload"]


async def until_state(socket, name: str, *, number: int | None = None) -> dict:
    return await until(
        socket,
        lambda state: state["state"] == name and number in (None, state["question_number"]),
    )


def sockets_of(player_id):
    return GameConnection.objects.filter(player_id=player_id).count()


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
    assert await database_sync_to_async(sockets_of)(third.player.pk) == 0
    await host_socket.disconnect()

    assert await database_sync_to_async(sockets_of)(host.player.pk) == 0


async def test_start_reaches_every_player_at_once(room):
    session, host, guest = room
    host_socket, _ = await authed(session.pk, host.token)
    guest_socket, _ = await authed(session.pk, guest.token)
    await next_state(host_socket)  # the guest came online

    await database_sync_to_async(rooms.start_room)(session.pk, host.player)

    for socket in (host_socket, guest_socket):
        state = await next_state(socket)
        assert state["payload"]["state"] == "countdown"
        assert state["payload"]["phase_ends_at"].endswith("Z")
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


async def test_a_failed_sync_closes_the_socket_for_a_fresh_start(room, monkeypatch):
    session, host, _guest = room
    host_socket, _ = await authed(session.pk, host.token)

    def broken_state(player_id):
        raise RuntimeError("simulated failure while building the state")

    monkeypatch.setattr(consumers, "_state_for", broken_state)
    await database_sync_to_async(rooms.join_room)(
        session.room_code, user=None, nickname="Sara", avatar="cat"
    )  # the broadcast makes the host's sync fail

    assert await closed_with(host_socket) == 1011  # the client reconnects and resyncs
    await host_socket.wait()
    assert await database_sync_to_async(sockets_of)(host.player.pk) == 0


async def test_a_crashed_socket_still_takes_its_player_offline(room, monkeypatch):
    session, host, _guest = room
    host_socket, _ = await authed(session.pk, host.token)

    def broken(self):
        raise RuntimeError("simulated crash in the consumer")

    monkeypatch.setattr(consumers.GameConsumer, "_request_sync", broken)
    await database_sync_to_async(rooms.join_room)(
        session.room_code, user=None, nickname="Sara", avatar="cat"
    )

    with pytest.raises(RuntimeError, match="simulated crash"):
        await host_socket.receive_output(timeout=3)
    assert await database_sync_to_async(sockets_of)(host.player.pk) == 0


# --- presence by heartbeat ------------------------------------------------------------


def _silence(player_id, seconds: int) -> None:
    """The player's socket stopped pinging `seconds` ago (e.g. the phone lost its network)."""
    GameConnection.objects.filter(player_id=player_id).update(
        last_seen_at=clock.utc_now() - timedelta(seconds=seconds)
    )


async def test_a_socket_that_went_silent_expires(room):
    session, host, guest = room
    host_socket, _ = await authed(session.pk, host.token)
    guest_socket, _ = await authed(session.pk, guest.token)
    await next_state(host_socket)  # Ali came online

    timeout = presence.PRESENCE_TIMEOUT.total_seconds()
    await database_sync_to_async(_silence)(guest.player.pk, timeout + 5)
    await host_socket.send_json_to({"type": "game.ping", "request_id": "p1"})

    # The host's heartbeat removes the dead socket and everyone is told.
    received = [await host_socket.receive_json_from(timeout=3) for _ in range(2)]
    assert sorted(event["type"] for event in received) == ["game.pong", "game.state_sync"]
    state = next(event for event in received if event["type"] == "game.state_sync")
    assert online_of(state) == {"Naz": True, "Ali": False}
    assert await database_sync_to_async(sockets_of)(guest.player.pk) == 0

    # Its own next ping brings it back.
    await guest_socket.send_json_to({"type": "game.ping", "request_id": "p2"})
    back = await until(host_socket, lambda state: all(p["online"] for p in state["players"]))
    assert {p["nickname"] for p in back["players"]} == {"Naz", "Ali"}
    await host_socket.disconnect()
    await guest_socket.disconnect()


# --- live play: the room moves on by itself -------------------------------------------


@pytest.fixture
def fast_phases(monkeypatch):
    """Phase lengths short enough for tests that wait in real time."""
    monkeypatch.setattr(rooms, "COUNTDOWN", timedelta(milliseconds=200))
    monkeypatch.setattr(live, "REVEAL_TIME", timedelta(milliseconds=200))
    monkeypatch.setattr(live, "LEADERBOARD_TIME", timedelta(milliseconds=200))


def _shorten_questions(session_id, seconds: int) -> None:
    for question in GameQuestion.objects.filter(session_id=session_id):
        question.content["time_limit_seconds"] = seconds
        question.save(update_fields=["content"])


def _answer(session_id, seat, number: int, *, correct: bool = True) -> None:
    content = GameQuestion.objects.get(session_id=session_id, number=number).content
    option = next(o["id"] for o in content["options"] if o["is_correct"] is correct)
    live.submit_answer(session_id, seat.player, number, option)


async def test_a_whole_game_runs_on_the_server_clock(room, fast_phases):
    session, host, guest = room
    await database_sync_to_async(_shorten_questions)(session.pk, 1)
    host_socket, _ = await authed(session.pk, host.token)
    guest_socket, _ = await authed(session.pk, guest.token)

    await database_sync_to_async(rooms.start_room)(session.pk, host.player)

    # Nobody sends anything: the sockets wake up at each deadline and move the game on.
    for socket in (host_socket, guest_socket):
        question = await until_state(socket, "question_active", number=1)
        assert question["question"]["answered_count"] == 0
        assert "is_correct" not in str(question["question"])  # the answer stays on the server

    # Both answer: the question ends at once, without waiting for its deadline.
    await database_sync_to_async(_answer)(session.pk, host, 1)
    # The others see how many answered — never what.
    counted = await until(
        guest_socket, lambda state: (state["question"] or {}).get("answered_count") == 1
    )
    assert counted["question"]["selected_option"] is None
    await database_sync_to_async(_answer)(session.pk, guest, 1, correct=False)
    for socket, outcome in ((host_socket, "correct"), (guest_socket, "wrong")):
        ended = await until_state(socket, "question_ended", number=1)
        assert ended["result"]["outcome"] == outcome
        assert sorted(item["count"] for item in ended["reveal"]["distribution"]) == [0, 0, 1, 1]

    board = await until_state(guest_socket, "leaderboard", number=1)
    assert [row["nickname"] for row in board["standings"]] == ["Naz", "Ali"]

    # Nobody answers question 2: it times out by itself.
    timed_out = await until_state(guest_socket, "question_ended", number=2)
    assert timed_out["result"]["outcome"] == "timeout"
    await until_state(guest_socket, "leaderboard", number=2)
    await until_state(guest_socket, "question_ended", number=3)

    finished = await until_state(guest_socket, "finished")
    assert finished["standings"][0]["nickname"] == "Naz"
    assert finished["summary"]["question_count"] == 3
    assert await closed_with(guest_socket) == consumers.CLOSE_GAME_OVER
    await host_socket.disconnect()


async def test_the_room_carries_on_without_the_host(room, fast_phases):
    session, host, guest = room
    await database_sync_to_async(_shorten_questions)(session.pk, 1)
    host_socket, _ = await authed(session.pk, host.token)
    guest_socket, _ = await authed(session.pk, guest.token)
    await database_sync_to_async(rooms.start_room)(session.pk, host.player)

    await host_socket.disconnect()  # the host's phone goes to the background

    assert (await until_state(guest_socket, "question_active", number=1))["room"]["host"][
        "online"
    ] is False
    await until_state(guest_socket, "leaderboard", number=1)
    await until_state(guest_socket, "question_active", number=2)
    await guest_socket.disconnect()


async def test_a_room_left_alone_catches_up_when_someone_returns(room, fast_phases):
    session, host, guest = room
    await database_sync_to_async(rooms.start_room)(session.pk, host.player)
    # Nobody is connected while the countdown ends: no socket is there to move the game on.
    await database_sync_to_async(GameSession.objects.filter(pk=session.pk).update)(
        phase_ends_at=clock.utc_now() - timedelta(seconds=30)
    )

    _socket, state = await authed(session.pk, guest.token)

    assert state["payload"]["state"] == "question_active"  # caught up when the socket came
    assert state["payload"]["question_number"] == 1
    await _socket.disconnect()
