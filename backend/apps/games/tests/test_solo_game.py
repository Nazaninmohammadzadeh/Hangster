import uuid

import pytest
from django.db import IntegrityError
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts import services as account_services
from apps.core.testing import throttle_rates
from apps.games.models import GamePlayer, GameQuestion, GameSession, PlayerAnswer
from apps.games.tests.conftest import START_URL, advance, answer, option_id, start_game
from apps.quizzes.models import Question, Quiz
from apps.quizzes.modes import GameMode
from apps.quizzes.tests.factories import make_quiz

pytestmark = pytest.mark.django_db


def state_url(game_id: str) -> str:
    return f"/api/games/{game_id}/"


# --- starting -----------------------------------------------------------------


def test_guest_starts_a_solo_game(api_client, quiz, clock):
    response = api_client.post(START_URL, {"quiz": "capitals"}, format="json")

    assert response.status_code == 201
    body = response.json()
    token, game = body["player_token"], body["game"]
    assert len(token) >= 40
    assert game["kind"] == "solo"
    assert game["mode"] == "classic_quiz"
    assert game["state"] == "question_active"
    assert (game["question_number"], game["question_count"]) == (1, 3)
    assert (game["score"], game["correct_count"]) == (0, 0)
    assert game["quiz"]["slug"] == "capitals"
    assert game["quiz"]["title"] == "World Capitals"
    assert set(game["quiz"]) == {"slug", "title", "cover", "category"}
    assert game["server_time"] == "2026-10-03T12:00:00.000Z"
    question = game["question"]
    assert question["number"] == 1
    assert question["text"] == "Question 1?"
    assert question["time_limit_seconds"] == 20
    assert question["started_at"] == "2026-10-03T12:00:00.000Z"
    assert question["ends_at"] == "2026-10-03T12:00:20.000Z"
    assert [set(option) for option in question["options"]] == [{"id", "text"}] * 4
    assert game["result"] is None
    assert game["summary"] is None
    # Answers stay on the server until the question has ended.
    assert "is_correct" not in response.content.decode()
    assert "explanation" not in question

    player = GamePlayer.objects.get()
    assert player.user is None
    assert player.display_name == "Guest"
    assert player.token_hash != token  # only the hash is stored


def test_signed_in_player_is_linked_to_the_account(auth_client, quiz, user, clock):
    start_game(auth_client)

    player = GamePlayer.objects.get()
    assert player.user == user
    assert player.display_name == "Nazanin"


def test_party_modes_are_not_solo_playable(api_client, clock):
    make_quiz(slug="party", mode=GameMode.WOULD_YOU_RATHER)

    response = api_client.post(START_URL, {"quiz": "party"}, format="json")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "not_solo_playable"


def test_only_published_quizzes_can_be_played(api_client, make_user, clock):
    owner = make_user()
    make_quiz(slug="draft", status=Quiz.Status.DRAFT)
    make_quiz(slug="private", visibility=Quiz.Visibility.PRIVATE, author=owner)
    make_quiz(slug="unlisted", visibility=Quiz.Visibility.UNLISTED)

    def status(slug):
        return api_client.post(START_URL, {"quiz": slug}, format="json").status_code

    assert status("draft") == 404
    assert status("private") == 404
    assert status("no-such-quiz") == 404
    assert status("unlisted") == 201  # anyone with the link can play


def test_a_published_quiz_without_questions_is_refused(api_client, clock):
    make_quiz(slug="empty", questions=0)

    response = api_client.post(START_URL, {"quiz": "empty"}, format="json")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "quiz_not_playable"


def test_starting_games_is_rate_limited(api_client, quiz, clock):
    with override_settings(**throttle_rates(game_start="2/min")):
        statuses = [
            api_client.post(START_URL, {"quiz": "capitals"}, format="json").status_code
            for _ in range(3)
        ]

    assert statuses == [201, 201, 429]


def test_editing_the_quiz_does_not_change_a_running_game(api_client, quiz, clock):
    game = start_game(api_client)
    Question.objects.filter(quiz=quiz, order=1).update(text="Edited?")

    assert api_client.get(state_url(game["id"])).json()["question"]["text"] == "Question 1?"


# --- answering ----------------------------------------------------------------


def test_a_fast_correct_answer_scores_by_speed(api_client, quiz, clock):
    game = start_game(api_client)
    clock.advance(seconds=5)

    response = answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))

    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "question_ended"
    assert (body["score"], body["correct_count"]) == (875, 1)
    result = body["result"]
    assert result["outcome"] == "correct"
    assert result["points"] == 875
    assert result["selected_option"] == result["correct_option"]
    assert result["explanation"] == ""
    assert PlayerAnswer.objects.get().elapsed_ms == 5000


def test_a_wrong_answer_scores_nothing_and_reveals_the_correct_option(api_client, quiz, clock):
    game = start_game(api_client)
    wrong = option_id(game["id"], 1, correct=False)

    body = answer(api_client, game["id"], 1, wrong).json()

    assert body["result"]["outcome"] == "wrong"
    assert body["result"]["points"] == 0
    assert body["result"]["selected_option"] == wrong
    assert body["result"]["correct_option"] == option_id(game["id"], 1, correct=True)
    assert (body["score"], body["correct_count"]) == (0, 0)


@pytest.mark.parametrize(
    ("number", "option", "status", "code"),
    [
        (2, None, 409, "not_current_question"),
        (1, str(uuid.uuid4()), 400, "invalid_option"),
    ],
)
def test_answers_must_match_the_current_question(
    api_client, quiz, clock, number, option, status, code
):
    game = start_game(api_client)
    option = option or option_id(game["id"], 2, correct=True)

    response = answer(api_client, game["id"], number, option)

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert not PlayerAnswer.objects.exists()


def test_each_question_takes_one_answer(api_client, quiz, clock):
    game = start_game(api_client)
    answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=False))

    response = answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "already_answered"
    assert api_client.get(state_url(game["id"])).json()["score"] == 0


def test_the_database_refuses_a_second_answer(api_client, quiz, clock):
    game = start_game(api_client)
    answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))
    first = PlayerAnswer.objects.get()

    with pytest.raises(IntegrityError):
        PlayerAnswer.objects.create(
            question=first.question,
            player=first.player,
            option_id=first.option_id,
            received_at=first.received_at,
            elapsed_ms=0,
        )


def test_invalid_answer_payload(api_client, quiz, clock):
    game = start_game(api_client)

    response = api_client.post(
        f"/api/games/{game['id']}/answers/", {"question": 0, "option": "x"}, format="json"
    )

    assert response.status_code == 400
    assert set(response.json()["error"]["fields"]) == {"question", "option"}


def test_an_answer_within_the_network_grace_counts(api_client, quiz, clock):
    game = start_game(api_client)
    clock.advance(seconds=20, milliseconds=500)

    body = answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True)).json()

    assert body["result"]["outcome"] == "correct"
    assert body["result"]["points"] == 500


def test_a_late_answer_is_refused_and_the_question_times_out(api_client, quiz, clock):
    game = start_game(api_client)
    clock.advance(seconds=20, milliseconds=800)

    response = answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "too_late"
    state = api_client.get(state_url(game["id"])).json()
    assert state["state"] == "question_ended"
    assert state["result"]["outcome"] == "timeout"
    assert state["result"]["selected_option"] is None
    assert state["result"]["points"] == 0
    assert not PlayerAnswer.objects.exists()


def test_reading_the_state_after_the_deadline_closes_the_question(api_client, quiz, clock):
    game = start_game(api_client)
    clock.advance(seconds=19)
    assert api_client.get(state_url(game["id"])).json()["state"] == "question_active"

    clock.advance(seconds=2)
    state = api_client.get(state_url(game["id"])).json()

    assert state["state"] == "question_ended"
    assert state["result"]["outcome"] == "timeout"
    assert GameQuestion.objects.get(number=1).closed_at is not None


# --- moving on ----------------------------------------------------------------


def test_next_is_safe_to_repeat(api_client, quiz, clock):
    game = start_game(api_client)
    answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))
    clock.advance(seconds=3)

    first = advance(api_client, game["id"], after=1).json()
    second = advance(api_client, game["id"], after=1).json()  # e.g. a retry after a lost response

    assert first["question_number"] == second["question_number"] == 2
    assert second["state"] == "question_active"
    assert second["question"]["started_at"] == "2026-10-03T12:00:03.000Z"
    assert second["seq"] == first["seq"]


def test_next_waits_until_the_question_has_ended(api_client, quiz, clock):
    game = start_game(api_client)

    body = advance(api_client, game["id"], after=1).json()

    assert (body["state"], body["question_number"]) == ("question_active", 1)


def test_a_whole_game(api_client, quiz, clock):
    game = start_game(api_client)
    game_id = game["id"]

    answer(api_client, game_id, 1, option_id(game_id, 1, correct=True))  # instant: 1000
    advance(api_client, game_id, after=1)
    answer(api_client, game_id, 2, option_id(game_id, 2, correct=False))
    advance(api_client, game_id, after=2)
    clock.advance(seconds=30)  # question 3 runs out
    advance(api_client, game_id, after=3)
    final = api_client.get(state_url(game_id)).json()

    assert final["state"] == "finished"
    assert final["finished_at"] == "2026-10-03T12:00:30.000Z"
    assert final["question"] is None
    summary = final["summary"]
    assert (summary["score"], summary["correct_count"], summary["question_count"]) == (1000, 1, 3)
    assert summary["duration_seconds"] == 30
    assert [item["outcome"] for item in summary["questions"]] == ["correct", "wrong", "timeout"]
    assert summary["questions"][0]["text"] == "Question 1?"
    assert len(summary["questions"][0]["options"]) == 4
    quiz.refresh_from_db()
    assert quiz.play_count == 1

    late = answer(api_client, game_id, 3, option_id(game_id, 3, correct=True))
    assert late.status_code == 409
    assert late.json()["error"]["code"] == "game_over"
    assert advance(api_client, game_id, after=3).json()["state"] == "finished"


def test_finished_games_feed_trending(api_client, quiz, clock):
    game = start_game(api_client)
    for number in range(1, 4):
        answer(api_client, game["id"], number, option_id(game["id"], number, correct=True))
        advance(api_client, game["id"], after=number)

    trending = api_client.get("/api/discover/").json()["trending"]

    assert [item["slug"] for item in trending] == ["capitals"]
    assert trending[0]["play_count"] == 1


def test_quitting_a_game(api_client, quiz, clock):
    game = start_game(api_client)

    body = api_client.post(f"/api/games/{game['id']}/abandon/").json()

    assert body["state"] == "abandoned"
    assert body["question"] is None
    quiz.refresh_from_db()
    assert quiz.play_count == 0  # only completed games count as plays
    response = answer(api_client, game["id"], 1, option_id(game["id"], 1, correct=True))
    assert response.json()["error"]["code"] == "game_over"


# --- who may see a game -----------------------------------------------------------


def test_only_the_player_can_open_a_game(user, session, quiz, make_user, clock):
    guest_game = start_game(APIClient())
    guest_url = state_url(guest_game["id"])
    owner = APIClient()
    owner.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    own_game = start_game(owner)  # now authenticated with this game's player token

    anonymous = APIClient()
    assert anonymous.get(guest_url).status_code == 404
    anonymous.credentials(HTTP_AUTHORIZATION="Player not-the-token")
    assert anonymous.get(guest_url).status_code == 404
    assert owner.get(guest_url).status_code == 404  # a token opens only its own game

    # The signed-in owner can also open their game with the account (e.g. from history).
    owner.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    assert owner.get(state_url(own_game["id"])).status_code == 200
    assert owner.get(guest_url).status_code == 404

    stranger = APIClient()
    stranger_session = account_services.start_session(make_user())
    stranger.credentials(HTTP_AUTHORIZATION=f"Bearer {stranger_session.access}")
    response = stranger.get(state_url(own_game["id"]))
    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Not found."}}


def test_state_reads_use_a_bounded_number_of_queries(
    api_client, quiz, clock, django_assert_max_num_queries
):
    game = start_game(api_client)

    with django_assert_max_num_queries(8):
        api_client.get(state_url(game["id"]))


# --- history ------------------------------------------------------------------------


def test_history_lists_the_accounts_finished_games(user, session, quiz, clock):
    player = APIClient()
    player.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    finished = start_game(player)
    for number in range(1, 4):
        answer(player, finished["id"], number, option_id(finished["id"], number, correct=True))
        advance(player, finished["id"], after=number)
    player.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    start_game(player)  # unfinished: not in the history (yet)
    start_game(APIClient())  # a guest's game belongs to nobody's history

    player.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    response = player.get("/api/games/history/")

    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    item = body["results"][0]
    assert item["id"] == finished["id"]
    assert (item["mode"], item["kind"], item["scored"]) == ("classic_quiz", "solo", True)
    assert item["quiz"]["title"] == "World Capitals"
    assert (item["score"], item["correct_count"], item["question_count"]) == (3000, 3, 3)
    assert item["finished_at"] == "2026-10-03T12:00:00.000Z"


def test_history_requires_an_account(api_client):
    assert api_client.get("/api/games/history/").status_code == 401


def test_admin_shows_games(admin_client, api_client, quiz, clock):
    game = start_game(api_client)

    assert admin_client.get("/admin/games/gamesession/").status_code == 200
    assert admin_client.get(f"/admin/games/gamesession/{game['id']}/change/").status_code == 200
    assert GameSession.objects.count() == 1
