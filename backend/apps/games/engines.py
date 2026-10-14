"""
Mode engines: what a game mode does with one question during play.

The lifecycle, timing and persistence are shared (services.py, live.py). An
engine only decides what players see while a question is open, whether an answer
is valid and correct, how many points it earns and what is revealed afterwards.
The classic engine serves classic quizzes and true/false; the opinion engine
serves This or That (Phase 6) and Would You Rather (Phase 7). Further social modes
add theirs in their phases.
"""

from typing import Any, Protocol
from uuid import UUID

from apps.games.exceptions import InvalidOption
from apps.quizzes.models import Question
from apps.quizzes.modes import GameMode, rules_for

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
    #: Right/wrong answers and points: a leaderboard between questions and standings at the
    #: end. Opinion modes have neither; they reveal who chose what and group statistics.
    scored: bool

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

    scored = True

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


class OpinionEngine:
    """
    Votes without a right answer (This or That, Would You Rather): any option counts,
    nobody scores. After each question everyone sees how the room split and who chose what.
    The modes differ in their content (short pairs vs. dilemmas), not in their rules.
    """

    scored = False

    def question_view(self, content: Content) -> Content:
        return ClassicQuizEngine().question_view(content) | {"points": 0}

    def check_answer(self, content: Content, option_id: UUID) -> bool | None:
        if any(option["id"] == str(option_id) for option in content["options"]):
            return None
        raise InvalidOption

    def score(self, content: Content, is_correct: bool | None, elapsed_ms: int) -> int:
        return 0

    def reveal(self, content: Content) -> Content:
        return {"correct_option": None, "explanation": content["explanation"]}


ENGINES: dict[str, ModeEngine] = {
    GameMode.CLASSIC_QUIZ: ClassicQuizEngine(),
    GameMode.TRUE_FALSE: ClassicQuizEngine(),
    GameMode.THIS_OR_THAT: OpinionEngine(),
    GameMode.WOULD_YOU_RATHER: OpinionEngine(),
}


def engine_for(mode: str) -> ModeEngine:
    return ENGINES[GameMode(mode)]


def is_scored(mode: str) -> bool:
    """Points and a leaderboard (also known for modes whose engine comes in a later phase)."""
    engine = ENGINES.get(GameMode(mode))
    return engine.scored if engine else not rules_for(mode).social
