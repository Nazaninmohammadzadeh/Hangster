import pytest

from apps.quizzes.modes import (
    MAX_POINTS,
    MAX_TIME_LIMIT_SECONDS,
    MIN_TIME_LIMIT_SECONDS,
    MODE_RULES,
    SOCIAL_MODES,
    Correctness,
    GameMode,
    QuestionType,
    rules_for,
)


def test_every_game_mode_has_rules():
    assert set(MODE_RULES) == set(GameMode)


@pytest.mark.parametrize("mode", list(GameMode))
def test_mode_rules_are_consistent(mode):
    rules = MODE_RULES[mode]

    assert rules.question_rules, "a mode must accept at least one question type"
    assert set(rules.question_rules) <= set(QuestionType)
    for rule in rules.question_rules.values():
        assert 0 <= rule.min_options <= rule.max_options
    assert 1 <= rules.min_questions <= rules.max_questions
    assert MIN_TIME_LIMIT_SECONDS <= rules.default_time_limit <= MAX_TIME_LIMIT_SECONDS
    assert 0 <= rules.default_points <= MAX_POINTS
    assert rules.min_players >= 1
    if rules.solo_playable:
        assert rules.min_players == 1


@pytest.mark.parametrize("mode", list(GameMode))
def test_only_scored_modes_have_correct_answers(mode):
    rules = MODE_RULES[mode]
    expected = Correctness.NONE if rules.social else Correctness.ONE

    assert {rule.correctness for rule in rules.question_rules.values()} == {expected}


def test_scored_quizzes_are_solo_and_party_games_need_a_group():
    party_modes = set(GameMode) - {GameMode.CLASSIC_QUIZ, GameMode.TRUE_FALSE}
    assert party_modes == SOCIAL_MODES
    assert rules_for("classic_quiz").solo_playable
    assert not rules_for("most_likely_to").solo_playable
    assert rules_for("most_likely_to").min_players == 3


def test_unknown_mode_is_rejected():
    with pytest.raises(ValueError, match="battle_royale"):
        rules_for("battle_royale")
