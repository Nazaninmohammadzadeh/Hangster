from collections.abc import Iterable
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.quizzes.models import Quiz
from apps.quizzes.signals import quizzes_removed
from apps.quizzes.validation import Problem, validate_quiz


class QuizValidationError(Exception):
    def __init__(self, problems: list[Problem]) -> None:
        super().__init__("; ".join(problem.message for problem in problems))
        self.problems = problems


@transaction.atomic
def publish_quiz(quiz: Quiz, *, visibility: str | None = None) -> Quiz:
    """Validate against the mode's rules, then make the quiz playable."""
    questions = list(quiz.questions.prefetch_related("options"))
    problems = validate_quiz(quiz, questions)
    if problems:
        raise QuizValidationError(problems)

    quiz.question_count = len(questions)
    quiz.status = Quiz.Status.PUBLISHED
    if visibility is not None:
        quiz.visibility = visibility
    quiz.published_at = quiz.published_at or timezone.now()
    quiz.save(
        update_fields=["question_count", "status", "visibility", "published_at", "updated_at"]
    )
    return quiz


@transaction.atomic
def archive_quizzes(quiz_ids: Iterable[UUID]) -> int:
    """Hide quizzes everywhere: no listing, no link, no new games, unfinished games end."""
    ids = list(quiz_ids)
    count = Quiz.objects.filter(pk__in=ids).update(
        status=Quiz.Status.ARCHIVED, updated_at=timezone.now()
    )
    announce_removed(ids)
    return count


def announce_removed(quiz_ids: Iterable[UUID]) -> None:
    """Tell other apps (games) — in the caller's transaction, so both changes land together."""
    quizzes_removed.send(sender=Quiz, quiz_ids=list(quiz_ids))
