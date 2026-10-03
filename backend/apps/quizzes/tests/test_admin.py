import pytest

from apps.quizzes.models import Quiz
from apps.quizzes.tests.factories import make_quiz

pytestmark = pytest.mark.django_db

QUIZ_ADMIN = "/admin/quizzes/quiz/"


def test_admin_pages_render(admin_client):
    quiz = make_quiz()

    assert admin_client.get(QUIZ_ADMIN).status_code == 200
    assert admin_client.get(f"{QUIZ_ADMIN}{quiz.pk}/change/").status_code == 200
    question = quiz.questions.get(order=1)
    assert admin_client.get(f"/admin/quizzes/question/{question.pk}/change/").status_code == 200


def test_publish_action_validates_each_quiz(admin_client):
    good = make_quiz(slug="good", status=Quiz.Status.DRAFT)
    bad = make_quiz(slug="bad", status=Quiz.Status.DRAFT, questions=2)

    response = admin_client.post(
        QUIZ_ADMIN,
        {"action": "validate_and_publish", "_selected_action": [str(good.pk), str(bad.pk)]},
        follow=True,
    )

    good.refresh_from_db()
    bad.refresh_from_db()
    assert good.status == Quiz.Status.PUBLISHED
    assert bad.status == Quiz.Status.DRAFT
    assert "Add at least 3 questions." in response.content.decode()


def test_archive_action_hides_the_quiz(admin_client, api_client):
    quiz = make_quiz(slug="retired")

    admin_client.post(QUIZ_ADMIN, {"action": "archive", "_selected_action": [str(quiz.pk)]})

    assert api_client.get("/api/quizzes/retired/").status_code == 404


def test_an_archived_quiz_can_be_published_again(admin_client, api_client):
    quiz = make_quiz(slug="comeback")
    selected = {"_selected_action": [str(quiz.pk)]}
    admin_client.post(QUIZ_ADMIN, {"action": "archive", **selected})

    admin_client.post(QUIZ_ADMIN, {"action": "validate_and_publish", **selected})

    assert api_client.get("/api/quizzes/comeback/").status_code == 200
    assert "comeback" in [
        item["slug"] for item in api_client.get("/api/quizzes/").json()["results"]
    ]
