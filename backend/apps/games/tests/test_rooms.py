import dataclasses

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.core.testing import throttle_rates
from apps.games import rooms
from apps.games.models import GameSession
from apps.quizzes.modes import MODE_RULES, GameMode
from apps.quizzes.services import archive_quizzes
from apps.quizzes.tests.factories import make_quiz

pytestmark = pytest.mark.django_db

HOST_URL = "/api/games/live/"
JOIN_URL = "/api/games/join/"


def host_room(client, *, slug="capitals", **identity) -> dict:
    body = {"quiz": slug, "nickname": "Naz", "avatar": "owl"} | identity
    response = client.post(HOST_URL, body, format="json")
    assert response.status_code == 201, response.json()
    data = response.json()
    client.credentials(HTTP_AUTHORIZATION=f"Player {data['player_token']}")
    return data["game"]


def join_room(client, code: str, nickname: str = "Ali", **extra):
    return client.post(
        JOIN_URL, {"code": code, "nickname": nickname, "avatar": "fox"} | extra, format="json"
    )


def joined(client, code: str, nickname: str = "Ali") -> dict:
    response = join_room(client, code, nickname)
    assert response.status_code == 201, response.json()
    data = response.json()
    client.credentials(HTTP_AUTHORIZATION=f"Player {data['player_token']}")
    return data["game"]


# --- hosting --------------------------------------------------------------------------


def test_a_guest_hosts_a_room(quiz, clock):
    game = host_room(APIClient())

    assert game["kind"] == "live"
    assert game["state"] == "lobby"
    assert game["question_number"] == 0
    assert game["question"] is None
    room = game["room"]
    assert len(room["code"]) == 6 and room["code"].isdigit()
    assert (room["min_players"], room["max_players"]) == (2, 20)
    assert game["phase_ends_at"] is None
    host = {
        "id": game["me"]["id"],
        "nickname": "Naz",
        "avatar": {"key": "owl", "emoji": "🦉", "color": "#78716C"},
        "is_host": True,
        "online": False,  # online = connected over the WebSocket
    }
    assert game["players"] == [host]
    assert room["host"] == {**host, "plays": True}
    assert game["me"] == {"id": game["me"]["id"], "is_host": True, "plays": True, "left": False}


def test_a_screen_hosts_without_playing(api_client, quiz, clock):
    response = api_client.post(HOST_URL, {"quiz": "capitals", "plays": False}, format="json")

    assert response.status_code == 201
    game = response.json()["game"]
    assert game["players"] == []  # the screen is not a player
    assert game["room"]["host"]["nickname"] == "Host"
    assert game["room"]["host"]["plays"] is False
    assert game["me"]["plays"] is False


def test_signed_in_hosts_use_their_profile(auth_client, user, quiz, clock):
    response = auth_client.post(HOST_URL, {"quiz": "capitals"}, format="json")

    assert response.status_code == 201
    host = response.json()["game"]["players"][0]
    assert host["nickname"] == "Nazanin"
    assert host["avatar"]["key"] == user.profile.avatar


def test_guests_need_a_name(api_client, quiz, clock):
    response = api_client.post(HOST_URL, {"quiz": "capitals", "nickname": "   "}, format="json")

    assert response.status_code == 400
    assert response.json()["error"]["fields"]["nickname"][0]["code"] == "display_name_blank"
    response = api_client.post(HOST_URL, {"quiz": "capitals"}, format="json")
    assert response.json()["error"]["fields"]["nickname"][0]["code"] == "required"


def test_only_modes_with_live_play_can_be_hosted(api_client, clock):
    make_quiz(slug="facts", mode=GameMode.TRUE_FALSE, questions=3)
    make_quiz(slug="party", mode=GameMode.MOST_LIKELY_TO)

    assert host_room(APIClient(), slug="facts")["mode"] == "true_false"
    party = api_client.post(HOST_URL, {"quiz": "party", "nickname": "Naz"}, format="json")
    assert party.status_code == 400
    assert party.json()["error"]["code"] == "not_live_playable"  # its engine: a later phase


def test_room_codes_are_unique_among_open_rooms(quiz, clock, monkeypatch):
    codes = iter(["123456", "123456", "654321", "123456"])
    monkeypatch.setattr(rooms, "new_room_code", lambda: next(codes))

    first = host_room(APIClient())
    second = host_room(APIClient())
    assert (first["room"]["code"], second["room"]["code"]) == ("123456", "654321")

    GameSession.objects.filter(pk=first["id"]).update(state=GameSession.State.FINISHED)
    assert host_room(APIClient())["room"]["code"] == "123456"  # free again once closed


# --- joining ----------------------------------------------------------------------------


def test_players_join_with_the_code(quiz, clock):
    host = APIClient()
    game = host_room(host)

    state = joined(APIClient(), game["room"]["code"], "  Ali  ")

    assert [player["nickname"] for player in state["players"]] == ["Naz", "Ali"]
    assert state["me"]["is_host"] is False
    assert len(host.get(f"/api/games/{game['id']}/").json()["players"]) == 2


@pytest.mark.parametrize(
    ("code", "status", "error"),
    [
        ("000000", 404, "room_not_found"),
        ("12ab56", 400, "validation_error"),
    ],
)
def test_wrong_codes(quiz, clock, code, status, error):
    host_room(APIClient())

    response = join_room(APIClient(), code)

    assert response.status_code == status
    assert response.json()["error"]["code"] == error


def test_names_are_unique_in_a_room(quiz, clock):
    game = host_room(APIClient())

    response = join_room(APIClient(), game["room"]["code"], "naz")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "nickname_taken"


def test_a_full_room_refuses_players(quiz, clock):
    game = host_room(APIClient())
    GameSession.objects.filter(pk=game["id"]).update(max_players=2)
    joined(APIClient(), game["room"]["code"], "Ali")

    response = join_room(APIClient(), game["room"]["code"], "Sara")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "room_full"


def test_a_started_room_refuses_players(quiz, clock):
    host = APIClient()
    game = host_room(host)
    joined(APIClient(), game["room"]["code"])
    host.post(f"/api/games/{game['id']}/start/")

    response = join_room(APIClient(), game["room"]["code"], "Late")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "game_already_started"


def test_a_forgotten_lobby_closes_instead_of_letting_people_in(quiz, clock):
    game = host_room(APIClient())
    clock.advance(hours=13)

    response = join_room(APIClient(), game["room"]["code"])

    assert response.status_code == 404
    assert GameSession.objects.get(pk=game["id"]).state == GameSession.State.ABANDONED


def test_joining_is_rate_limited(quiz, clock):
    with override_settings(**throttle_rates(game_join="2/min")):
        statuses = [join_room(APIClient(), "000000").status_code for _ in range(3)]

    assert statuses == [404, 404, 429]


# --- starting and leaving -------------------------------------------------------------------


def test_only_the_host_starts_and_only_with_enough_players(quiz, clock):
    host = APIClient()
    game = host_room(host)
    start_url = f"/api/games/{game['id']}/start/"

    alone = host.post(start_url)
    assert alone.status_code == 409
    assert alone.json()["error"]["code"] == "not_enough_players"

    guest = APIClient()
    joined(guest, game["room"]["code"])
    not_host = guest.post(start_url)
    assert not_host.status_code == 403
    assert not_host.json()["error"]["code"] == "not_host"

    started = host.post(start_url).json()
    assert started["state"] == "countdown"
    assert started["phase_ends_at"] == "2026-10-03T12:00:03.000Z"
    clock.advance(seconds=1)
    again = host.post(start_url).json()  # a retried request changes nothing
    assert again["phase_ends_at"] == "2026-10-03T12:00:03.000Z"
    assert again["seq"] == started["seq"]


def test_a_screen_host_needs_two_players(api_client, quiz, clock):
    response = api_client.post(HOST_URL, {"quiz": "capitals", "plays": False}, format="json")
    data = response.json()
    api_client.credentials(HTTP_AUTHORIZATION=f"Player {data['player_token']}")
    start_url = f"/api/games/{data['game']['id']}/start/"
    joined(APIClient(), data["game"]["room"]["code"], "Ali")

    assert api_client.post(start_url).json()["error"]["code"] == "not_enough_players"
    joined(APIClient(), data["game"]["room"]["code"], "Sara")
    assert api_client.post(start_url).json()["state"] == "countdown"


def test_party_modes_need_their_minimum(clock, monkeypatch):
    # Once a party mode can be played live, its own minimum applies (Most Likely To: 3).
    rules = dataclasses.replace(MODE_RULES[GameMode.MOST_LIKELY_TO], live_playable=True)
    monkeypatch.setitem(MODE_RULES, GameMode.MOST_LIKELY_TO, rules)
    make_quiz(slug="party", mode=GameMode.MOST_LIKELY_TO)
    host = APIClient()
    game = host_room(host, slug="party")
    joined(APIClient(), game["room"]["code"], "Ali")

    assert host.post(f"/api/games/{game['id']}/start/").json()["error"]["code"] == (
        "not_enough_players"
    )
    joined(APIClient(), game["room"]["code"], "Sara")
    assert host.post(f"/api/games/{game['id']}/start/").json()["state"] == "countdown"


def test_a_player_leaves(quiz, clock):
    host = APIClient()
    game = host_room(host)
    guest = APIClient()
    joined(guest, game["room"]["code"])

    left = guest.post(f"/api/games/{game['id']}/leave/").json()

    assert left["me"]["left"] is True
    assert [player["nickname"] for player in left["players"]] == ["Naz"]
    assert host.get(f"/api/games/{game['id']}/").json()["state"] == "lobby"


def test_the_host_leaving_closes_the_room(quiz, clock):
    host = APIClient()
    game = host_room(host)
    guest = APIClient()
    joined(guest, game["room"]["code"])

    host.post(f"/api/games/{game['id']}/leave/")

    assert guest.get(f"/api/games/{game['id']}/").json()["state"] == "abandoned"
    assert join_room(APIClient(), game["room"]["code"], "Sara").status_code == 404


def test_quitting_a_room_means_leaving_it(quiz, clock):
    host = APIClient()
    game = host_room(host)

    quit_ = host.post(f"/api/games/{game['id']}/abandon/")

    assert quit_.json()["error"]["code"] == "not_allowed_in_this_game"


def test_archiving_the_quiz_closes_its_open_rooms(quiz, clock):
    host = APIClient()
    game = host_room(host)

    archive_quizzes([quiz.pk])

    assert host.get(f"/api/games/{game['id']}/").json()["state"] == "cancelled"
    assert join_room(APIClient(), game["room"]["code"]).status_code == 404
