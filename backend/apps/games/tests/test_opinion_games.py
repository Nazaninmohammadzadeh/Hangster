"""Opinion games live (This or That, Would You Rather): votes, the split, group results."""

import pytest
from rest_framework.test import APIClient

from apps.games.models import GameSession
from apps.games.serializers import percentages
from apps.games.tests.live_helpers import Seat, host, join
from apps.quizzes.modes import GameMode
from apps.quizzes.tests.factories import make_quiz

pytestmark = pytest.mark.django_db


@pytest.fixture(params=[GameMode.THIS_OR_THAT, GameMode.WOULD_YOU_RATHER])
def food(request, db):
    """Three questions, two options each, 10 s per question — for each opinion mode."""
    quiz = make_quiz(slug="food-fight", mode=request.param, questions=3)
    quiz.questions.update(time_limit_seconds=10, points=0)
    return quiz


@pytest.fixture
def room(food, clock) -> tuple[Seat, Seat, Seat]:
    """Naz (host), Ali and Sara, all connected; question 1 is open."""
    naz = host("food-fight")
    code = naz.state()["room"]["code"]
    ali, sara = join(code, "Ali"), join(code, "Sara")
    for seat in (naz, ali, sara):
        seat.online()
    naz.client.post(f"/api/games/{naz.game_id}/start/")
    clock.advance(seconds=3)
    assert naz.state()["state"] == "question_active"
    return naz, ali, sara


def vote(seat: Seat, number: int, index: int):
    return seat.answer(number, correct=None, index=index)


def test_votes_have_no_right_answer_and_no_points(room, clock):
    naz, _ali, _sara = room
    state = naz.state()
    assert state["scored"] is False
    assert state["question"]["points"] == 0
    assert len(state["question"]["options"]) == 2

    clock.advance(seconds=1)
    voted = vote(naz, 1, 1).json()

    assert voted["score"] == 0
    assert voted["question"]["selected_option"] == state["question"]["options"][1]["id"]
    assert voted["reveal"] is None  # nobody sees the split before everyone voted


def test_the_reveal_shows_the_split_and_who_chose_what(room, clock):
    naz, ali, sara = room
    vote(naz, 1, 0)
    vote(ali, 1, 0)
    state = vote(sara, 1, 1).json()  # the last vote ends the question

    assert state["state"] == "question_ended"
    assert state["result"] == {
        "outcome": "voted",
        "selected_option": state["question"]["options"][1]["id"],
        "points": 0,
        "correct_option": None,
        "explanation": "",
    }
    first, second = state["reveal"]["distribution"]
    assert (first["count"], first["percent"]) == (2, 67)
    assert (second["count"], second["percent"]) == (1, 33)
    assert {voter["nickname"] for voter in first["voters"]} == {"Naz", "Ali"}
    assert [voter["nickname"] for voter in second["voters"]] == ["Sara"]
    assert state["reveal"]["majority_option"] == first["option_id"]
    assert state["reveal"]["correct_option"] is None


def test_a_tie_has_no_majority(room, clock):
    naz, ali, _sara = room
    vote(naz, 1, 0)
    vote(ali, 1, 1)
    clock.advance(seconds=11)  # Sara never votes

    reveal = naz.state()["reveal"]

    assert [item["percent"] for item in reveal["distribution"]] == [50, 50]
    assert reveal["majority_option"] is None


def test_no_leaderboard_between_questions(room, clock):
    naz, ali, _sara = room
    for seat in room:
        vote(seat, 1, 0)

    clock.advance(seconds=6)
    state = ali.state()

    assert (state["state"], state["question_number"]) == ("question_active", 2)
    assert state["standings"] is None
    # The host may move on early, straight to the next question too.
    for seat in room:
        vote(seat, 2, 1)
    assert naz.skip(2, "question_ended").json()["question_number"] == 3


def test_group_results_at_the_end(room, clock, food):
    naz, ali, sara = room
    # Naz and Ali agree on everything; Sara agrees with them once.
    for number, sara_choice in ((1, 0), (2, 1), (3, 1)):
        vote(naz, number, 0)
        vote(ali, number, 0)
        vote(sara, number, sara_choice)
        clock.advance(seconds=6)
        naz.state()

    state = sara.state()

    assert state["state"] == "finished"
    assert (state["standings"], state["summary"]) == (None, None)
    group = state["group_results"]
    assert [item["number"] for item in group["questions"]] == [1, 2, 3]
    assert [option["percent"] for option in group["questions"][0]["options"]] == [100, 0]
    assert group["most_united"] == 1
    assert group["most_divisive"] == 2
    assert [p["nickname"] for p in group["best_pair"]["players"]] == ["Naz", "Ali"]
    assert (group["best_pair"]["same"], group["best_pair"]["of"]) == (3, 3)
    mine = state["my_results"]
    assert (mine["votes"], mine["with_majority"], mine["question_count"]) == (3, 1, 3)
    assert mine["best_match"]["player"]["nickname"] == "Naz"
    assert (mine["best_match"]["same"], mine["best_match"]["of"]) == (1, 3)
    food.refresh_from_db()
    assert food.play_count == 1


def test_a_screen_host_sees_the_group_results_only(food, clock):
    screen = host("food-fight", plays=False)
    code = screen.state()["room"]["code"]
    ali, sara = join(code, "Ali"), join(code, "Sara")
    for seat in (ali, sara):
        seat.online()
    screen.client.post(f"/api/games/{screen.game_id}/start/")
    clock.advance(seconds=3)
    for number in (1, 2, 3):
        screen.state()
        vote(ali, number, 0)
        vote(sara, number, 0)
        clock.advance(seconds=6)

    state = screen.state()

    assert state["state"] == "finished"
    assert state["group_results"]["best_pair"]["same"] == 3
    assert state["my_results"] is None
    assert GameSession.objects.get(pk=screen.game_id).state == "finished"


def test_percentages_always_add_up_to_100():
    assert percentages([1, 1, 1]) == [34, 33, 33]
    assert percentages([2, 1]) == [67, 33]
    assert percentages([0, 0]) == [0, 0]
    assert percentages([5, 0]) == [100, 0]


def test_history_marks_vote_games_as_unscored(user, session, food, clock):
    account = APIClient()
    account.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    naz = Seat(account.post("/api/games/live/", {"quiz": "food-fight"}, format="json").json())
    ali = join(naz.state()["room"]["code"], "Ali")
    naz.online()
    ali.online()
    naz.client.post(f"/api/games/{naz.game_id}/start/")
    clock.advance(seconds=3)
    for number in (1, 2, 3):
        naz.state()
        vote(naz, number, 0)
        vote(ali, number, 1)
        clock.advance(seconds=6)
    assert naz.state()["state"] == "finished"

    item = account.get("/api/games/history/").json()["results"][0]

    assert (item["mode"], item["kind"], item["scored"]) == (food.game_mode, "live", False)
