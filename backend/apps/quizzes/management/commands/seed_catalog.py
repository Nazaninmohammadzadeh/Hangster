"""
Load (or update) the official Hangster catalog from apps/quizzes/seed/.

Idempotent: categories and quizzes are matched by slug; questions and options
get UUID v5 ids derived from the quiz slug and their position, so re-seeding
updates rows in place and anything that references them later keeps working.
Every quiz goes through the same publish validation as user-created quizzes.
"""

import json
import random
import uuid
from pathlib import Path
from typing import Any

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import F

from apps.quizzes.models import Category, Option, Question, Quiz
from apps.quizzes.modes import Correctness, GameMode, QuestionType, rules_for
from apps.quizzes.services import QuizValidationError, publish_quiz

SEED_DIR = Path(__file__).resolve().parents[2] / "seed"
SEED_NAMESPACE = uuid.UUID("6f1c5f8e-3a52-4c8e-9a51-2b0f5c7d4e10")

DEFAULT_QUESTION_TYPE = {
    GameMode.CLASSIC_QUIZ: QuestionType.MULTIPLE_CHOICE,
    GameMode.TRUE_FALSE: QuestionType.TRUE_FALSE,
    GameMode.THIS_OR_THAT: QuestionType.THIS_OR_THAT,
    GameMode.WOULD_YOU_RATHER: QuestionType.WOULD_YOU_RATHER,
    GameMode.MOST_LIKELY_TO: QuestionType.MOST_LIKELY_TO,
    GameMode.WHO_KNOWS_ME: QuestionType.MULTIPLE_CHOICE,
    GameMode.COUPLE_MATCH: QuestionType.MULTIPLE_CHOICE,
}


def stable_id(*parts: object) -> uuid.UUID:
    return uuid.uuid5(SEED_NAMESPACE, "/".join(str(part) for part in parts))


class Command(BaseCommand):
    help = "Load or update the official quiz catalog from apps/quizzes/seed/."

    def handle(self, *args, **options) -> None:
        categories = json.loads((SEED_DIR / "categories.json").read_text(encoding="utf-8"))
        quiz_files = sorted((SEED_DIR / "quizzes").glob("*.json"))

        with transaction.atomic():
            for position, data in enumerate(categories):
                Category.objects.update_or_create(
                    slug=data["slug"],
                    defaults={
                        "name": data["name"],
                        "emoji": data["emoji"],
                        "color": data["color"],
                        "description": data.get("description", ""),
                        "sort_order": data.get("sort_order", position),
                        "is_active": True,
                    },
                )
            for path in quiz_files:
                self._load_quiz(json.loads(path.read_text(encoding="utf-8")), path.name)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {len(categories)} categories and {len(quiz_files)} quizzes."
            )
        )

    def _load_quiz(self, data: dict[str, Any], filename: str) -> None:
        mode = GameMode(data["game_mode"])
        rules = rules_for(mode)
        try:
            category = Category.objects.get(slug=data["category"])
        except Category.DoesNotExist as error:
            raise CommandError(f"{filename}: unknown category {data['category']!r}") from error

        quiz, _ = Quiz.objects.update_or_create(
            slug=data["slug"],
            defaults={
                "title": data["title"],
                "description": data.get("description", ""),
                "category": category,
                "language": data.get("language", "en"),
                "game_mode": mode,
                "is_official": True,
                "author": None,
                "cover_emoji": data.get("cover", {}).get("emoji", ""),
                "cover_color": data.get("cover", {}).get("color", ""),
                "is_featured": data.get("featured", False),
            },
        )

        # Move existing rows out of the way of the unique (quiz, order) constraint.
        quiz.questions.update(order=F("order") + 1000)
        kept_ids = []
        for index, item in enumerate(data["questions"]):
            question = self._load_question(quiz, rules, index, item, data, filename)
            kept_ids.append(question.id)
        quiz.questions.exclude(id__in=kept_ids).delete()

        try:
            publish_quiz(quiz, visibility=Quiz.Visibility.PUBLIC)
        except QuizValidationError as error:
            details = "\n  ".join(problem.message for problem in error.problems)
            raise CommandError(f"{filename} is invalid:\n  {details}") from error

    def _load_question(self, quiz, rules, index, item, quiz_data, filename) -> Question:
        question_type = QuestionType(item.get("type", DEFAULT_QUESTION_TYPE[quiz.game_mode]))
        rule = rules.question_rules.get(question_type)
        if rule is None:
            raise CommandError(f"{filename} q{index + 1}: {question_type} not allowed in this mode")

        question, _ = Question.objects.update_or_create(
            id=stable_id(quiz.slug, "q", index),
            defaults={
                "quiz": quiz,
                "type": question_type,
                "text": item["text"],
                "explanation": item.get("explanation", ""),
                "time_limit_seconds": item.get(
                    "time_limit", quiz_data.get("time_limit", rules.default_time_limit)
                ),
                "points": item.get("points", rules.default_points),
                "order": index + 1,
            },
        )

        options = self._options_for(question_type, rule.correctness, item, quiz.slug, index)
        question.options.update(order=F("order") + 100)
        kept_ids = []
        for order, (option_key, text, is_correct) in enumerate(options, start=1):
            option, _ = Option.objects.update_or_create(
                id=stable_id(quiz.slug, "q", index, "o", option_key),
                defaults={
                    "question": question,
                    "text": text,
                    "order": order,
                    "is_correct": is_correct,
                },
            )
            kept_ids.append(option.id)
        question.options.exclude(id__in=kept_ids).delete()
        return question

    @staticmethod
    def _options_for(question_type, correctness, item, quiz_slug, index):
        """Returns (stable key, text, is_correct) in display order."""
        if question_type == QuestionType.TRUE_FALSE:
            answer = bool(item["answer"])
            return [("true", "True", answer), ("false", "False", not answer)]
        texts = item.get("options", [])
        if correctness == Correctness.NONE:
            return [(position, text, None) for position, text in enumerate(texts)]
        # Scored: the first option in the file is the correct one. Shuffle with a
        # fixed seed so the answer isn't always first and the order is stable.
        options = [(position, text, position == 0) for position, text in enumerate(texts)]
        random.Random(f"{quiz_slug}:{index}").shuffle(options)  # noqa: S311 (not security)
        return options
