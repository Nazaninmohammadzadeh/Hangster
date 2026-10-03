"""
Mode engines: what a game mode does with one question during play.

The lifecycle, timing and persistence are shared (services.py). An engine only
decides what players see while a question is open, whether an answer is valid
and correct, how many points it earns and what is revealed afterwards. The
classic engine serves classic quizzes and true/false; the social modes get
their engines with live rooms (Phases 6 to 10).
"""

from typing import Any, Protocol
from uuid import UUID

from apps.games.exceptions import InvalidOption
from apps.quizzes.models import Question
from apps.quizzes.modes import GameMode

Content = dict[str, Any]


def snapshot_question(question: Question) -> Content:
    """Copy of a catalog question for one game (options must be prefetched)."""
    return {
        "type": question.type,
        "text": question.text,
        "image_url": question.image_url,
        "explanation": question.explanation,
        "time_limit_seconds": question.time_limit_seconds,
        "points": question.points,
        "options": [
            {"id": str(option.id), "text": option.text, "is_correct": option.is_correct}
            for option in question.options.all()
        ],
    }


def speed_points(base_points: int, elapsed_ms: int, time_limit_seconds: int) -> int:
    """A correct answer earns 50 to 100 % of the question's points: the faster, the more."""
    limit_ms = time_limit_seconds * 1000
    elapsed = min(max(elapsed_ms, 0), limit_ms)
    fraction_left = 1 - elapsed / limit_ms
    return int(base_points * (0.5 + 0.5 * fraction_left) + 0.5)  # rounded half up


class ModeEngine(Protocol):
    def question_view(self, content: Content) -> Content:
        """What players see while the question is open (never the answer)."""
        ...

    def check_answer(self, content: Content, option_id: UUID) -> bool | None:
        """True/False for scored modes, None for opinions; raises InvalidOption."""
        ...

    def score(self, content: Content, is_correct: bool | None, elapsed_ms: int) -> int: ...

    def reveal(self, content: Content) -> Content:
        """What everyone may see once the question has ended."""
        ...


class ClassicQuizEngine:
    """Multiple choice and true/false: one correct option, faster answers score more."""

    def question_view(self, content: Content) -> Content:
        return {
            "type": content["type"],
            "text": content["text"],
            "image_url": content["image_url"],
            "time_limit_seconds": content["time_limit_seconds"],
            "points": content["points"],
            "options": [
                {"id": option["id"], "text": option["text"]} for option in content["options"]
            ],
        }

    def check_answer(self, content: Content, option_id: UUID) -> bool | None:
        for option in content["options"]:
            if option["id"] == str(option_id):
                return bool(option["is_correct"])
        raise InvalidOption

    def score(self, content: Content, is_correct: bool | None, elapsed_ms: int) -> int:
        if not is_correct:
            return 0
        return speed_points(content["points"], elapsed_ms, content["time_limit_seconds"])

    def reveal(self, content: Content) -> Content:
        correct = next(option["id"] for option in content["options"] if option["is_correct"])
        return {"correct_option": correct, "explanation": content["explanation"]}


ENGINES: dict[str, ModeEngine] = {
    GameMode.CLASSIC_QUIZ: ClassicQuizEngine(),
    GameMode.TRUE_FALSE: ClassicQuizEngine(),
}


def engine_for(mode: str) -> ModeEngine:
    return ENGINES[GameMode(mode)]
