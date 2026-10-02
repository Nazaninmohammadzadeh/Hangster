"""
Publish-time validation (master plan §19): a quiz must satisfy its mode's rules
before anyone can play it. Used for seed content now and user-created quizzes
in Phase 12, so both go through exactly the same checks.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from apps.quizzes.models import Question, Quiz
from apps.quizzes.modes import (
    MAX_POINTS,
    MAX_TIME_LIMIT_SECONDS,
    MIN_TIME_LIMIT_SECONDS,
    Correctness,
    rules_for,
)


@dataclass(frozen=True, slots=True)
class Problem:
    code: str
    message: str
    #: 1-based question number, or None for quiz-level problems.
    question: int | None = None


def validate_quiz(quiz: Quiz, questions: Sequence[Question]) -> list[Problem]:
    """Questions must come with their options prefetched (`prefetch_related("options")`)."""
    rules = rules_for(quiz.game_mode)
    problems: list[Problem] = []

    if not quiz.title.strip():
        problems.append(Problem("title_required", "Add a title."))
    if len(questions) < rules.min_questions:
        problems.append(
            Problem("too_few_questions", f"Add at least {rules.min_questions} questions.")
        )
    if len(questions) > rules.max_questions:
        problems.append(
            Problem("too_many_questions", f"Use at most {rules.max_questions} questions.")
        )

    for number, question in enumerate(questions, start=1):
        problems.extend(_validate_question(number, question, rules.question_rules))
    return problems


def _validate_question(number: int, question: Question, question_rules) -> list[Problem]:
    def problem(code: str, message: str) -> Problem:
        return Problem(code, f"Question {number}: {message}", number)

    rule = question_rules.get(question.type)
    if rule is None:
        return [problem("unsupported_question_type", "this question type isn't used in this mode.")]

    problems: list[Problem] = []
    if not question.text.strip():
        problems.append(problem("question_text_required", "add the question text."))
    if not MIN_TIME_LIMIT_SECONDS <= question.time_limit_seconds <= MAX_TIME_LIMIT_SECONDS:
        problems.append(
            problem(
                "invalid_time_limit",
                f"time limit must be {MIN_TIME_LIMIT_SECONDS} to {MAX_TIME_LIMIT_SECONDS} seconds.",
            )
        )
    if question.points > MAX_POINTS:
        problems.append(problem("invalid_points", f"points must be at most {MAX_POINTS}."))

    options = list(question.options.all())
    if not rule.min_options <= len(options) <= rule.max_options:
        expected = (
            str(rule.min_options)
            if rule.min_options == rule.max_options
            else f"{rule.min_options} to {rule.max_options}"
        )
        problems.append(problem("invalid_option_count", f"needs {expected} options."))
    if any(not option.text.strip() for option in options):
        problems.append(problem("option_text_required", "every option needs text."))
    texts = [option.text.strip().casefold() for option in options]
    if len(set(texts)) != len(texts):
        problems.append(problem("duplicate_options", "options must be different."))

    if rule.correctness == Correctness.ONE:
        if any(option.is_correct is None for option in options):
            problems.append(problem("correctness_required", "mark every option right or wrong."))
        if sum(option.is_correct is True for option in options) != 1:
            problems.append(
                problem("one_correct_option_required", "mark exactly one correct option.")
            )
    elif any(option.is_correct is not None for option in options):
        problems.append(
            problem("no_correct_option_allowed", "opinion questions have no correct option.")
        )
    return problems
