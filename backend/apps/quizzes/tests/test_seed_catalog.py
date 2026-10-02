import io
import json

import pytest
from django.core.management import CommandError, call_command

from apps.quizzes.management.commands import seed_catalog
from apps.quizzes.management.commands.seed_catalog import stable_id
from apps.quizzes.models import Category, Option, Question, Quiz
from apps.quizzes.modes import GameMode, QuestionType
from apps.quizzes.selectors import categories_with_quizzes
from apps.quizzes.validation import validate_quiz

pytestmark = pytest.mark.django_db


def seed() -> None:
    call_command("seed_catalog", stdout=io.StringIO())


def test_official_catalog_is_valid_and_covers_every_mode_and_category():
    seed()

    quizzes = list(Quiz.objects.all())
    assert len(quizzes) == 15
    assert {quiz.game_mode for quiz in quizzes} == set(GameMode)
    assert Category.objects.count() == 12
    assert categories_with_quizzes().count() == 12  # no empty shelves
    for quiz in quizzes:
        questions = list(quiz.questions.prefetch_related("options"))
        assert validate_quiz(quiz, questions) == [], quiz.slug
        assert quiz.question_count == len(questions)
        assert (quiz.status, quiz.visibility) == (Quiz.Status.PUBLISHED, Quiz.Visibility.PUBLIC)
        assert quiz.is_official
        assert quiz.author is None
        # Engagement numbers are real or zero, never invented.
        assert (quiz.play_count, quiz.like_count) == (0, 0)


def test_correct_answers_are_spread_over_all_positions():
    seed()

    positions = Option.objects.filter(
        is_correct=True, question__type=QuestionType.MULTIPLE_CHOICE
    ).values_list("order", flat=True)

    assert set(positions) == {1, 2, 3, 4}


def test_reseeding_updates_rows_in_place():
    seed()
    question_ids = set(Question.objects.values_list("id", flat=True))
    options = set(Option.objects.values_list("id", "order", "is_correct"))
    published = dict(Quiz.objects.values_list("slug", "published_at"))

    seed()

    assert set(Question.objects.values_list("id", flat=True)) == question_ids
    assert set(Option.objects.values_list("id", "order", "is_correct")) == options
    assert dict(Quiz.objects.values_list("slug", "published_at")) == published
    assert Question.objects.get(quiz__slug="world-capitals", order=1).id == stable_id(
        "world-capitals", "q", 0
    )


@pytest.fixture
def seed_dir(tmp_path, monkeypatch):
    (tmp_path / "quizzes").mkdir()
    categories = [{"slug": "trivia", "name": "Trivia", "emoji": "🧠", "color": "#6366F1"}]
    (tmp_path / "categories.json").write_text(json.dumps(categories), encoding="utf-8")
    monkeypatch.setattr(seed_catalog, "SEED_DIR", tmp_path)
    return tmp_path


def write_quiz(seed_dir, questions, **overrides) -> None:
    data = {
        "slug": "mini",
        "title": "Mini quiz",
        "category": "trivia",
        "game_mode": "classic_quiz",
        "questions": questions,
    } | overrides
    (seed_dir / "quizzes" / "mini.json").write_text(json.dumps(data), encoding="utf-8")


def multiple_choice(text):
    return {"text": text, "options": [f"{text} (right)", f"{text} (wrong)", f"{text} (also wrong)"]}


def test_reseeding_applies_edits_and_drops_removed_questions(seed_dir):
    write_quiz(seed_dir, [multiple_choice(text) for text in ("One", "Two", "Three", "Four")])
    seed()
    first_id = Question.objects.get(order=1).id

    write_quiz(seed_dir, [multiple_choice(text) for text in ("One, reworded", "Two", "Three")])
    seed()

    quiz = Quiz.objects.get(slug="mini")
    assert [question.text for question in quiz.questions.all()] == [
        "One, reworded",
        "Two",
        "Three",
    ]
    assert quiz.questions.get(order=1).id == first_id
    assert quiz.question_count == 3
    assert Option.objects.filter(question__quiz=quiz).count() == 9
    correct = Option.objects.get(question__quiz=quiz, question__order=1, is_correct=True)
    assert correct.text == "One, reworded (right)"


def test_true_false_and_opinion_questions(seed_dir):
    write_quiz(
        seed_dir,
        [{"text": f"Statement {number}", "answer": number % 2 == 0} for number in range(3)],
        game_mode="true_false",
    )
    seed()

    first = Question.objects.get(order=1)
    assert first.type == QuestionType.TRUE_FALSE
    assert list(first.options.values_list("text", "is_correct")) == [
        ("True", True),
        ("False", False),
    ]

    write_quiz(
        seed_dir,
        [{"text": f"A or B #{number}?", "options": ["A", "B"]} for number in range(3)],
        game_mode="this_or_that",
    )
    seed()

    first = Question.objects.get(order=1)
    assert (first.type, first.time_limit_seconds, first.points) == ("this_or_that", 10, 0)
    assert list(first.options.values_list("text", "is_correct")) == [("A", None), ("B", None)]


@pytest.mark.parametrize(
    ("questions", "overrides", "message"),
    [
        ([multiple_choice("One"), multiple_choice("Two")], {}, "mini.json is invalid"),
        ([multiple_choice("One")] * 3, {"category": "nope"}, "unknown category 'nope'"),
        (
            [multiple_choice("One"), {"type": "this_or_that", "text": "?", "options": ["A", "B"]}],
            {},
            "mini.json q2: this_or_that not allowed in this mode",
        ),
    ],
)
def test_invalid_seed_is_rejected_without_partial_writes(seed_dir, questions, overrides, message):
    write_quiz(seed_dir, questions, **overrides)

    with pytest.raises(CommandError, match=message):
        seed()

    assert not Quiz.objects.exists()
    assert not Category.objects.exists()
