"""Clients of a live room for REST-level tests (a seat per player)."""

from rest_framework.test import APIClient

from apps.games import presence
from apps.games.models import GameQuestion
from apps.games.tests.conftest import option_id

HOST_URL = "/api/games/live/"
JOIN_URL = "/api/games/join/"


class Seat:
    """A player's client in the room."""

    def __init__(self, data: dict) -> None:
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Player {data['player_token']}")
        self.game_id = data["game"]["id"]
        self.player_id = data["game"]["me"]["id"]

    def state(self) -> dict:
        return self.client.get(f"/api/games/{self.game_id}/").json()

    def answer(
        self, number: int, *, correct: bool = True, option: str | None = None, index: int = 0
    ):
        """The right/wrong option of a scored quiz, or option `index` of an opinion."""
        option = option or (
            option_id(self.game_id, number, correct=correct)
            if correct is not None
            else option_at(self.game_id, number, index)
        )
        return self.client.post(
            f"/api/games/{self.game_id}/answers/",
            {"question": number, "option": option},
            format="json",
        )

    def skip(self, after: int, phase: str | None):
        body = {"after": after} | ({"phase": phase} if phase else {})
        return self.client.post(f"/api/games/{self.game_id}/next/", body, format="json")

    def online(self) -> None:
        """Connect a (pretend) socket: the player counts as present."""
        presence.socket_opened(self.player_id, f"test.{self.player_id}")


def host(quiz_slug: str = "capitals", **extra) -> Seat:
    body = {"quiz": quiz_slug, "nickname": "Naz", "avatar": "owl"} | extra
    response = APIClient().post(HOST_URL, body, format="json")
    assert response.status_code == 201, response.json()
    return Seat(response.json())


def join(code: str, nickname: str) -> Seat:
    response = APIClient().post(JOIN_URL, {"code": code, "nickname": nickname}, format="json")
    assert response.status_code == 201, response.json()
    return Seat(response.json())


def option_at(game_id: str, number: int, index: int) -> str:
    content = GameQuestion.objects.get(session_id=game_id, number=number).content
    return content["options"][index]["id"]
