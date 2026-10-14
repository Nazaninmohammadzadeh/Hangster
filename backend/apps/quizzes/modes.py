"""
Game mode registry — the single source of truth for what each mode allows.

Every mode/question-type string in the codebase comes from these enums
(master plan §12). Content validation (seed, user-generated quizzes) and,
from Phase 4, the game engine read their rules from MODE_RULES instead of
hardcoding assumptions.
"""

from dataclasses import dataclass
from enum import StrEnum

from django.db import models


class GameMode(models.TextChoices):
    CLASSIC_QUIZ = "classic_quiz", "Classic quiz"
    TRUE_FALSE = "true_false", "True or false"
    THIS_OR_THAT = "this_or_that", "This or that"
    WOULD_YOU_RATHER = "would_you_rather", "Would you rather"
    MOST_LIKELY_TO = "most_likely_to", "Most likely to"
    WHO_KNOWS_ME = "who_knows_me", "Who knows me better"
    COUPLE_MATCH = "couple_match", "Couple match"


class QuestionType(models.TextChoices):
    MULTIPLE_CHOICE = "multiple_choice", "Multiple choice"
    TRUE_FALSE = "true_false", "True or false"
    THIS_OR_THAT = "this_or_that", "This or that"
    WOULD_YOU_RATHER = "would_you_rather", "Would you rather"
    # Players are the options, chosen at runtime.
    MOST_LIKELY_TO = "most_likely_to", "Most likely to"
    # Reserved for future modes; no mode accepts them yet.
    OPEN_TEXT = "open_text", "Open text"
    PLAYER_SELECTION = "player_selection", "Player selection"


class Correctness(StrEnum):
    ONE = "one"  # exactly one option is correct (is_correct True/False)
    NONE = "none"  # opinion/personal question (is_correct is null)


@dataclass(frozen=True, slots=True)
class QuestionRule:
    min_options: int
    max_options: int
    correctness: Correctness


@dataclass(frozen=True, slots=True)
class ModeRules:
    question_rules: dict[str, QuestionRule]
    #: Has right/wrong answers (scored quiz) vs. votes/matches (social game).
    social: bool
    #: Can be played alone (Phase 3 solo play).
    solo_playable: bool
    min_players: int
    #: Can be played in a live room already (each mode's live engine arrives in its phase).
    live_playable: bool = False
    min_questions: int = 3
    max_questions: int = 50
    default_time_limit: int = 20
    default_points: int = 1000


MIN_TIME_LIMIT_SECONDS = 5
MAX_TIME_LIMIT_SECONDS = 120
MAX_POINTS = 2000

_MULTIPLE_CHOICE_SCORED = QuestionRule(2, 4, Correctness.ONE)
_TRUE_FALSE = QuestionRule(2, 2, Correctness.ONE)
_TWO_WAY_OPINION = QuestionRule(2, 2, Correctness.NONE)
_PERSONAL_CHOICE = QuestionRule(2, 4, Correctness.NONE)
_PLAYER_VOTE = QuestionRule(0, 0, Correctness.NONE)

MODE_RULES: dict[str, ModeRules] = {
    GameMode.CLASSIC_QUIZ: ModeRules(
        question_rules={
            QuestionType.MULTIPLE_CHOICE: _MULTIPLE_CHOICE_SCORED,
            QuestionType.TRUE_FALSE: _TRUE_FALSE,
        },
        social=False,
        solo_playable=True,
        live_playable=True,
        min_players=1,
    ),
    GameMode.TRUE_FALSE: ModeRules(
        question_rules={QuestionType.TRUE_FALSE: _TRUE_FALSE},
        social=False,
        solo_playable=True,
        live_playable=True,
        min_players=1,
        default_time_limit=15,
    ),
    GameMode.THIS_OR_THAT: ModeRules(
        question_rules={QuestionType.THIS_OR_THAT: _TWO_WAY_OPINION},
        social=True,
        solo_playable=False,
        min_players=2,
        live_playable=True,
        default_time_limit=10,
        default_points=0,
    ),
    GameMode.WOULD_YOU_RATHER: ModeRules(
        question_rules={QuestionType.WOULD_YOU_RATHER: _TWO_WAY_OPINION},
        social=True,
        solo_playable=False,
        min_players=2,
        live_playable=True,
        default_time_limit=15,
        default_points=0,
    ),
    GameMode.MOST_LIKELY_TO: ModeRules(
        question_rules={QuestionType.MOST_LIKELY_TO: _PLAYER_VOTE},
        social=True,
        solo_playable=False,
        min_players=3,
        default_time_limit=15,
        default_points=0,
    ),
    GameMode.WHO_KNOWS_ME: ModeRules(
        question_rules={QuestionType.MULTIPLE_CHOICE: _PERSONAL_CHOICE},
        social=True,
        solo_playable=False,
        min_players=2,
    ),
    GameMode.COUPLE_MATCH: ModeRules(
        question_rules={QuestionType.MULTIPLE_CHOICE: _PERSONAL_CHOICE},
        social=True,
        solo_playable=False,
        min_players=2,
        default_points=0,
    ),
}

SOCIAL_MODES = frozenset(mode for mode, rules in MODE_RULES.items() if rules.social)


def rules_for(mode: str) -> ModeRules:
    return MODE_RULES[GameMode(mode)]
