import pytest

from apps.quizzes.models import Option, Question, Quiz
from apps.quizzes.modes import GameMode, QuestionType
from apps.quizzes.services import QuizValidationError, publish_quiz
from apps.quizzes.tests.factories import make_quiz
from apps.quizzes.validation import validate_quiz

pytestmark = pytest.mark.django_db


def problems_of(quiz):
    return validate_quiz(quiz, list(quiz.questions.prefetch_related("options")))


def codes_of(quiz):
    return [problem.code for problem in problems_of(quiz)]


def first_question_options(quiz):
    return Option.objects.filter(question__quiz=quiz, question__order=1)


@pytest.mark.parametrize("mode", list(GameMode))
def test_valid_quiz_of_every_mode_passes(mode):
    assert problems_of(make_quiz(mode=mode)) == []


def test_title_is_required():
    assert codes_of(make_quiz(title="   ")) == ["title_required"]


def test_question_count_limits():
    assert codes_of(make_quiz(questions=2)) == ["too_few_questions"]
    assert codes_of(make_quiz(mode=GameMode.MOST_LIKELY_TO, questions=51)) == ["too_many_questions"]


def test_question_type_must_belong_to_the_mode():
    quiz = make_quiz()
    Question.objects.filter(quiz=quiz, order=2).update(type=QuestionType.WOULD_YOU_RATHER)

    problems = problems_of(quiz)

    assert [(problem.code, problem.question) for problem in problems] == [
        ("unsupported_question_type", 2)
    ]
    assert problems[0].message.startswith("Question 2:")


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"text": "  "}, "question_text_required"),
        ({"time_limit_seconds": 4}, "invalid_time_limit"),
        ({"time_limit_seconds": 121}, "invalid_time_limit"),
        ({"points": 2001}, "invalid_points"),
    ],
)
def test_question_fields_are_checked(changes, code):
    quiz = make_quiz()
    # .update() skips model validators: publish validation must not rely on them.
    Question.objects.filter(quiz=quiz, order=1).update(**changes)

    assert codes_of(quiz) == [code]


def test_multiple_choice_needs_at_least_two_options():
    quiz = make_quiz()
    first_question_options(quiz).exclude(order=1).delete()

    assert codes_of(quiz) == ["invalid_option_count"]


def test_multiple_choice_allows_at_most_four_options():
    quiz = make_quiz()
    Option.objects.create(
        question=quiz.questions.get(order=1), text="Option 5", order=5, is_correct=False
    )

    assert codes_of(quiz) == ["invalid_option_count"]


def test_most_likely_to_questions_have_no_options():
    quiz = make_quiz(mode=GameMode.MOST_LIKELY_TO)
    Option.objects.create(question=quiz.questions.get(order=1), text="Alex", order=1)

    problems = problems_of(quiz)

    assert [problem.code for problem in problems] == ["invalid_option_count"]
    assert problems[0].message == "Question 1: needs 0 options."


def test_options_need_distinct_text():
    quiz = make_quiz()
    options = first_question_options(quiz)
    options.filter(order=2).update(text="  ")
    options.filter(order=4).update(text=" option 3 ")  # "Option 3" with other case/spaces

    assert codes_of(quiz) == ["option_text_required", "duplicate_options"]


@pytest.mark.parametrize(
    ("correct_flags", "codes"),
    [
        ([True, True, False, False], ["one_correct_option_required"]),
        ([False, False, False, False], ["one_correct_option_required"]),
        ([True, None, False, False], ["correctness_required"]),
    ],
)
def test_scored_questions_need_exactly_one_correct_option(correct_flags, codes):
    quiz = make_quiz()
    for order, flag in enumerate(correct_flags, start=1):
        first_question_options(quiz).filter(order=order).update(is_correct=flag)

    assert codes_of(quiz) == codes


def test_opinion_questions_cannot_have_a_correct_option():
    quiz = make_quiz(mode=GameMode.WOULD_YOU_RATHER)
    first_question_options(quiz).filter(order=1).update(is_correct=True)

    assert codes_of(quiz) == ["no_correct_option_allowed"]


def test_publish_makes_a_valid_draft_playable():
    quiz = make_quiz(status=Quiz.Status.DRAFT, visibility=Quiz.Visibility.PRIVATE, questions=4)
    Quiz.objects.filter(pk=quiz.pk).update(question_count=0)
    quiz.refresh_from_db()

    publish_quiz(quiz, visibility=Quiz.Visibility.UNLISTED)

    quiz.refresh_from_db()
    assert quiz.status == Quiz.Status.PUBLISHED
    assert quiz.visibility == Quiz.Visibility.UNLISTED
    assert quiz.question_count == 4
    assert quiz.published_at is not None


def test_republishing_keeps_visibility_and_first_publish_date():
    quiz = make_quiz(visibility=Quiz.Visibility.UNLISTED)
    first_published = quiz.published_at

    publish_quiz(quiz)

    quiz.refresh_from_db()
    assert quiz.visibility == Quiz.Visibility.UNLISTED
    assert quiz.published_at == first_published


def test_invalid_quiz_is_not_published():
    quiz = make_quiz(status=Quiz.Status.DRAFT, questions=2)

    with pytest.raises(QuizValidationError) as caught:
        publish_quiz(quiz, visibility=Quiz.Visibility.PUBLIC)

    assert [problem.code for problem in caught.value.problems] == ["too_few_questions"]
    quiz.refresh_from_db()
    assert quiz.status == Quiz.Status.DRAFT
