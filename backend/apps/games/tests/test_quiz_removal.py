import pytest
from rest_framework.test import APIClient

from apps.games.models import GameSession
from apps.games.tests.conftest import advance, answer, option_id, start_game
from apps.quizzes.models import Quiz

pytestmark = pytest.mark.django_db

QUIZ_ADMIN = "/admin/quizzes/quiz/"


def finish(client, game_id: str, questions: int = 3) -> None:
    for number in range(1, questions + 1):
        answer(client, game_id, number, option_id(game_id, number, correct=True))
        advance(client, game_id, after=number)


def test_archiving_a_quiz_ends_its_unfinished_games(admin_client, quiz, clock):
    running = APIClient()
    running_game = start_game(running)
    done = APIClient()
    done_game = start_game(done)
    finish(done, done_game["id"])

    response = admin_client.post(
        QUIZ_ADMIN,
        {"action": "archive", "_selected_action": [str(quiz.pk)]},
        follow=True,
    )

    assert "their unfinished games were ended" in response.content.decode()
    state = running.get(f"/api/games/{running_game['id']}/").json()
    assert state["state"] == "cancelled"
    assert state["question"] is None
    late = answer(running, running_game["id"], 1, option_id(running_game["id"], 1, correct=True))
    assert late.status_code == 409
    assert late.json()["error"]["code"] == "game_over"
    # Results of finished games stay the player's record.
    assert GameSession.objects.get(pk=done_game["id"]).state == GameSession.State.FINISHED


def test_taking_a_quiz_back_to_draft_in_the_admin_ends_its_games(admin_client, quiz, clock):
    player = APIClient()
    game = start_game(player)
    change_url = f"{QUIZ_ADMIN}{quiz.pk}/change/"
    form = admin_client.get(change_url).context["adminform"].form
    data = {name: value for name, value in form.initial.items() if value is not None}
    data.update(
        {
            "category": quiz.category_id,
            "status": Quiz.Status.DRAFT,
            "questions-TOTAL_FORMS": "0",
            "questions-INITIAL_FORMS": "0",
        }
    )
    data.pop("author", None)

    response = admin_client.post(change_url, data)

    assert response.status_code == 302, response.context["adminform"].form.errors
    assert player.get(f"/api/games/{game['id']}/").json()["state"] == "cancelled"


def test_other_quizzes_keep_their_games(admin_client, quiz, clock):
    other = Quiz.objects.create(
        slug="other",
        title="Other",
        category=quiz.category,
        game_mode=quiz.game_mode,
        status=Quiz.Status.PUBLISHED,
        visibility=Quiz.Visibility.PUBLIC,
    )
    player = APIClient()
    game = start_game(player)

    admin_client.post(QUIZ_ADMIN, {"action": "archive", "_selected_action": [str(other.pk)]})

    assert player.get(f"/api/games/{game['id']}/").json()["state"] == "question_active"
