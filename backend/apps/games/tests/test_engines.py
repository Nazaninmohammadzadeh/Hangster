import uuid

import pytest

from apps.games.engines import ClassicQuizEngine, speed_points
from apps.games.exceptions import InvalidOption

CONTENT = {
    "type": "multiple_choice",
    "text": "Capital of Canada?",
    "image_url": "",
    "explanation": "Ottawa, not Toronto.",
    "time_limit_seconds": 20,
    "points": 1000,
    "options": [
        {"id": "00000000-0000-0000-0000-000000000001", "text": "Toronto", "is_correct": False},
        {"id": "00000000-0000-0000-0000-000000000002", "text": "Ottawa", "is_correct": True},
    ],
}


@pytest.mark.parametrize(
    ("elapsed_ms", "points"),
    [
        (-50, 1000),  # clock jitter never earns more than the maximum
        (0, 1000),
        (5_000, 875),
        (10_000, 750),
        (20_000, 500),
        (20_700, 500),  # inside the network grace: still a correct answer
    ],
)
def test_speed_points(elapsed_ms, points):
    assert speed_points(1000, elapsed_ms, 20) == points


def test_speed_points_round_half_up():
    assert speed_points(5, 20_000, 20) == 3  # 2.5 → 3
    assert speed_points(3, 10_000, 20) == 2  # 2.25 → 2


def test_question_view_never_contains_answers():
    view = ClassicQuizEngine().question_view(CONTENT)

    assert view["options"] == [
        {"id": "00000000-0000-0000-0000-000000000001", "text": "Toronto"},
        {"id": "00000000-0000-0000-0000-000000000002", "text": "Ottawa"},
    ]
    assert "explanation" not in view
    assert "is_correct" not in str(view)


def test_check_score_and_reveal():
    engine = ClassicQuizEngine()

    assert engine.check_answer(CONTENT, uuid.UUID(int=2)) is True
    assert engine.check_answer(CONTENT, uuid.UUID(int=1)) is False
    assert engine.score(CONTENT, False, 0) == 0
    assert engine.score(CONTENT, True, 10_000) == 750
    assert engine.reveal(CONTENT) == {
        "correct_option": "00000000-0000-0000-0000-000000000002",
        "explanation": "Ottawa, not Toronto.",
    }
    with pytest.raises(InvalidOption):
        engine.check_answer(CONTENT, uuid.UUID(int=3))
