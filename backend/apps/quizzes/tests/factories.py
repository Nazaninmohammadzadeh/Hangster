"""Small builders for valid catalog data in tests."""

from itertools import count

from django.utils import timezone

from apps.quizzes.models import Category, Option, Question, Quiz
from apps.quizzes.modes import GameMode, QuestionType

_sequence = count(1)

_QUESTION_SHAPE = {
    GameMode.CLASSIC_QUIZ: (QuestionType.MULTIPLE_CHOICE, 4, True),
    GameMode.TRUE_FALSE: (QuestionType.TRUE_FALSE, 2, True),
    GameMode.THIS_OR_THAT: (QuestionType.THIS_OR_THAT, 2, False),
    GameMode.WOULD_YOU_RATHER: (QuestionType.WOULD_YOU_RATHER, 2, False),
    GameMode.MOST_LIKELY_TO: (QuestionType.MOST_LIKELY_TO, 0, False),
    GameMode.WHO_KNOWS_ME: (QuestionType.MULTIPLE_CHOICE, 4, False),
    GameMode.COUPLE_MATCH: (QuestionType.MULTIPLE_CHOICE, 4, False),
}


def make_category(slug: str | None = None, **fields) -> Category:
    number = next(_sequence)
    slug = slug or f"category-{number}"
    defaults = {"name": slug.replace("-", " ").title(), "emoji": "🎲", "color": "#123456"}
    return Category.objects.create(slug=slug, **(defaults | fields))


def add_question(quiz: Quiz, order: int, **fields) -> Question:
    question_type, option_count, scored = _QUESTION_SHAPE[GameMode(quiz.game_mode)]
    question = Question.objects.create(
        quiz=quiz,
        type=fields.pop("type", question_type),
        text=fields.pop("text", f"Question {order}?"),
        order=order,
        time_limit_seconds=fields.pop("time_limit_seconds", 20),
        **fields,
    )
    for position in range(1, option_count + 1):
        Option.objects.create(
            question=question,
            text=f"Option {position}",
            order=position,
            is_correct=(position == 1) if scored else None,
        )
    return question


def make_quiz(
    *,
    mode: str = GameMode.CLASSIC_QUIZ,
    category: Category | None = None,
    questions: int = 3,
    status: str = Quiz.Status.PUBLISHED,
    visibility: str = Quiz.Visibility.PUBLIC,
    **fields,
) -> Quiz:
    number = next(_sequence)
    fields.setdefault("slug", f"quiz-{number}")
    fields.setdefault("title", f"Quiz {number}")
    fields.setdefault("is_official", fields.get("author") is None)
    if status == Quiz.Status.PUBLISHED:
        fields.setdefault("published_at", timezone.now())
    quiz = Quiz.objects.create(
        category=category or make_category(),
        game_mode=mode,
        status=status,
        visibility=visibility,
        question_count=questions,
        **fields,
    )
    for order in range(1, questions + 1):
        add_question(quiz, order)
    return quiz
