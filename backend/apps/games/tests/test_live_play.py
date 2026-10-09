"""Live play over REST on the frozen server clock: the question cycle, answers, scores."""

import pytest
from rest_framework.test import APIClient

from apps.games import presence
from apps.games.models import GameSession
from apps.games.tests.conftest import option_id

pytestmark = pytest.mark.django_db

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

    def answer(self, number: int, *, correct: bool = True, option: str | None = None):
        option = option or option_id(self.game_id, number, correct=correct)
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


@pytest.fixture
def started(quiz, clock):
    """Naz (host) and Ali, both connected; the countdown is over: question 1 is open."""
    naz = host()
    code = naz.state()["room"]["code"]
    ali = join(code, "Ali")
    naz.online()
    ali.online()
    assert naz.client.post(f"/api/games/{naz.game_id}/start/").status_code == 200
    clock.advance(seconds=3)
    assert naz.state()["state"] == "question_active"  # opened at 12:00:03 (a socket would)
    return naz, ali


# --- the cycle ----------------------------------------------------------------------------


def test_the_first_question_opens_when_the_countdown_ends(quiz, clock):
    naz = host()
    join(naz.state()["room"]["code"], "Ali")
    naz.client.post(f"/api/games/{naz.game_id}/start/")

    clock.advance(seconds=2.9)
    assert naz.state()["state"] == "countdown"
    clock.advance(seconds=0.2)
    state = naz.state()

    assert state["state"] == "question_active"
    assert state["phase_ends_at"] is None
    question = state["question"]
    assert question["number"] == 1
    # The question starts when the server opens it: everyone gets the full 20 seconds.
    assert (question["started_at"], question["ends_at"]) == (
        "2026-10-03T12:00:03.100Z",
        "2026-10-03T12:00:23.100Z",
    )
    assert (question["answered_count"], question["player_count"]) == (0, 2)
    assert all(set(option) == {"id", "text"} for option in question["options"])


def test_answers_are_scored_on_the_server_by_speed(started, clock):
    naz, ali = started

    clock.advance(seconds=5)
    state = naz.answer(1).json()

    assert state["state"] == "question_active"  # Ali hasn't answered yet
    assert state["score"] == 875  # 1000 * (0.5 + 0.5 * 15/20)
    assert state["question"]["selected_option"] == option_id(naz.game_id, 1, correct=True)
    assert state["question"]["answered_count"] == 1
    assert state["result"] is None  # no answer is revealed while the question is open
    theirs = ali.state()["question"]
    assert (theirs["answered_count"], theirs["selected_option"]) == (1, None)


def test_the_question_ends_once_every_connected_player_answered(started, clock):
    naz, ali = started
    naz.answer(1)

    state = ali.answer(1, correct=False).json()

    assert state["state"] == "question_ended"
    assert state["result"]["outcome"] == "wrong"
    assert state["result"]["correct_option"] == option_id(naz.game_id, 1, correct=True)
    reveal = state["reveal"]
    counts = {item["option_id"]: item["count"] for item in reveal["distribution"]}
    assert counts[option_id(naz.game_id, 1, correct=True)] == 1
    assert sum(counts.values()) == 2
    assert reveal["correct_option"] == state["result"]["correct_option"]
    assert state["phase_ends_at"] == "2026-10-03T12:00:09.000Z"  # 6 s to look at it


def test_nobody_waits_for_an_offline_player(started, clock):
    naz, ali = started
    presence.socket_closed(f"test.{ali.player_id}")  # Ali's phone went to the background

    assert naz.answer(1).json()["state"] == "question_ended"
    assert ali.state()["result"]["outcome"] == "timeout"


def test_a_question_nobody_finishes_times_out(started, clock):
    naz, _ali = started

    clock.advance(seconds=20.75)
    assert naz.state()["state"] == "question_active"  # the answer grace is still running
    clock.advance(seconds=0.01)
    state = naz.state()

    assert state["state"] == "question_ended"
    assert state["result"] == {
        "outcome": "timeout",
        "selected_option": None,
        "points": 0,
        "correct_option": option_id(naz.game_id, 1, correct=True),
        "explanation": "",
    }


def test_late_duplicate_and_foreign_answers_are_refused(started, clock):
    naz, ali = started

    assert naz.answer(2).json()["error"]["code"] == "not_current_question"
    assert naz.answer(1, option="00000000-0000-0000-0000-000000000001").status_code == 400
    naz.answer(1)
    assert naz.answer(1).json()["error"]["code"] == "already_answered"
    clock.advance(seconds=21)
    late = ali.answer(1)
    assert late.status_code == 409
    assert late.json()["error"]["code"] == "too_late"


def test_reveal_then_leaderboard_then_the_next_question(started, clock):
    naz, ali = started
    clock.advance(seconds=2)
    naz.answer(1)  # fast and right
    clock.advance(seconds=8)
    ali.answer(1)  # slow and right

    clock.advance(seconds=6)
    board = ali.state()
    assert board["state"] == "leaderboard"
    assert board["phase_ends_at"] == "2026-10-03T12:00:24.000Z"
    assert [(row["nickname"], row["rank"]) for row in board["standings"]] == [
        ("Naz", 1),
        ("Ali", 2),
    ]
    assert board["standings"][0]["delta"] == board["standings"][0]["score"] == 950
    assert board["question"] is None

    clock.advance(seconds=5)
    state = ali.state()
    assert (state["state"], state["question_number"]) == ("question_active", 2)
    assert state["question"]["answered_count"] == 0


def test_equal_scores_share_a_rank(started, clock):
    naz, ali = started
    naz.answer(1, correct=False)
    ali.answer(1, correct=False)
    clock.advance(seconds=6)

    ranks = [row["rank"] for row in naz.state()["standings"]]

    assert ranks == [1, 1]


def test_the_host_can_move_on_early(started, clock):
    naz, ali = started
    naz.answer(1)
    ali.answer(1)

    assert ali.skip(1, "question_ended").json()["error"]["code"] == "not_host"
    assert naz.skip(1, None).status_code == 400  # live rooms name the phase
    board = naz.skip(1, "question_ended").json()
    assert board["state"] == "leaderboard"
    again = naz.skip(1, "question_ended").json()  # a repeated tap doesn't skip the leaderboard
    assert (again["state"], again["seq"]) == ("leaderboard", board["seq"])
    assert naz.skip(1, "leaderboard").json()["state"] == "question_active"


def test_the_game_finishes_after_the_last_reveal(started, clock, quiz):
    naz, ali = started
    for number in (1, 2, 3):
        naz.answer(number)
        ali.answer(number, correct=number == 1)
        if number < 3:
            naz.skip(number, "question_ended")
            naz.skip(number, "leaderboard")

    clock.advance(seconds=6)
    state = ali.state()

    assert state["state"] == "finished"
    assert state["phase_ends_at"] is None
    assert [row["nickname"] for row in state["standings"]] == ["Naz", "Ali"]
    assert state["summary"]["correct_count"] == 1
    assert len(state["summary"]["questions"]) == 3
    quiz.refresh_from_db()
    assert quiz.play_count == 1  # a completed live game is a play
    # The code is free again for a new room.
    session = GameSession.objects.get(pk=naz.game_id)
    assert session.state not in GameSession.ACTIVE_STATES


# --- who may play ---------------------------------------------------------------------


def test_a_screen_host_runs_the_game_without_answering(quiz, clock):
    screen = host(plays=False)
    code = screen.state()["room"]["code"]
    ali, sara = join(code, "Ali"), join(code, "Sara")
    for seat in (ali, sara):
        seat.online()
    screen.client.post(f"/api/games/{screen.game_id}/start/")
    clock.advance(seconds=3)

    assert screen.answer(1).json()["error"]["code"] == "not_a_player"
    ali.answer(1)
    sara.answer(1, correct=False)  # the screen isn't waited for
    state = screen.state()

    assert state["state"] == "question_ended"
    assert state["result"] is None  # nothing personal to show
    assert state["reveal"]["distribution"]
    clock.advance(seconds=6)
    assert [row["nickname"] for row in screen.state()["standings"]] == ["Ali", "Sara"]


def test_a_player_who_left_cannot_answer_and_is_not_waited_for(started, clock):
    naz, ali = started
    naz.answer(1)

    ali.client.post(f"/api/games/{ali.game_id}/leave/")

    assert ali.answer(1).json()["error"]["code"] == "not_a_player"
    state = naz.state()
    assert state["state"] == "question_ended"  # Ali was the only one missing
    clock.advance(seconds=6)
    assert [row["nickname"] for row in naz.state()["standings"]] == ["Naz"]


def test_the_host_leaving_ends_the_game_for_everyone(started, clock):
    naz, ali = started

    naz.client.post(f"/api/games/{naz.game_id}/leave/")

    assert ali.state()["state"] == "abandoned"
    assert ali.answer(1).json()["error"]["code"] == "game_over"


def test_finished_live_games_join_the_history(user, session, quiz, clock):
    account = APIClient()
    account.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    response = account.post(HOST_URL, {"quiz": "capitals"}, format="json")
    naz = Seat(response.json())
    ali = join(naz.state()["room"]["code"], "Ali")
    naz.online()
    ali.online()
    naz.client.post(f"/api/games/{naz.game_id}/start/")
    clock.advance(seconds=3)
    for number in (1, 2, 3):
        naz.answer(number)
        ali.answer(number)
        if number < 3:
            naz.skip(number, "question_ended")
            naz.skip(number, "leaderboard")
    clock.advance(seconds=6)
    assert naz.state()["state"] == "finished"

    history = account.get("/api/games/history/").json()["results"]

    assert [item["id"] for item in history] == [naz.game_id]
