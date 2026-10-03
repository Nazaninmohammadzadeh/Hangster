from datetime import UTC, datetime, timedelta

import pytest

from apps.games.models import GameQuestion
from apps.quizzes.tests.factories import make_quiz

START_URL = "/api/games/solo/"


class FrozenClock:
    """The server clock under test control (apps.core.clock.utc_now)."""

    def __init__(self) -> None:
        self.now = datetime(2026, 10, 3, 12, 0, tzinfo=UTC)

    def advance(self, **delta: float) -> None:
        self.now += timedelta(**delta)


@pytest.fixture
def clock(monkeypatch) -> FrozenClock:
    frozen = FrozenClock()
    monkeypatch.setattr("apps.core.clock.utc_now", lambda: frozen.now)
    return frozen


@pytest.fixture
def quiz(db):
    """A published classic quiz: 3 questions, 4 options, 20 s and 1000 points each."""
    return make_quiz(slug="capitals", title="World Capitals", questions=3)


def start_game(client, slug: str = "capitals") -> dict:
    """Starts a solo game and authenticates `client` as its player."""
    response = client.post(START_URL, {"quiz": slug}, format="json")
    assert response.status_code == 201, response.json()
    body = response.json()
    client.credentials(HTTP_AUTHORIZATION=f"Player {body['player_token']}")
    return body["game"]


def option_id(game_id: str, number: int, *, correct: bool) -> str:
    content = GameQuestion.objects.get(session_id=game_id, number=number).content
    return next(option["id"] for option in content["options"] if option["is_correct"] is correct)


def answer(client, game_id: str, number: int, option: str):
    return client.post(
        f"/api/games/{game_id}/answers/", {"question": number, "option": option}, format="json"
    )


def advance(client, game_id: str, after: int):
    return client.post(f"/api/games/{game_id}/next/", {"after": after}, format="json")
