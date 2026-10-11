"""
Live rooms in play (docs/game-engine.md → Live play): the question cycle after "start".

    COUNTDOWN ─3 s→ QUESTION_ACTIVE ─deadline, or every connected player answered→
    QUESTION_ENDED ─reveal 6 s→ LEADERBOARD ─5 s→ QUESTION_ACTIVE … ;
    after the reveal of the last question → FINISHED

Modes without scores (This or That) have no leaderboard: the reveal leads straight to
the next question.

Every phase ends at a deadline stored with the session (`phase_ends_at`, or the open
question's `ends_at` + answer grace). Correctness never depends on a timer firing:
`advance_due` performs every transition whose deadline has passed and is called by each
request and socket that touches the room. Timers only make it happen on time — every
connected socket wakes up at the next deadline (apps.games.consumers), so the room moves
on even when the host is gone. The host may cut the reveal or the leaderboard short
(`skip`); nobody can go back.

Like every change, each transition locks the session row, bumps `seq` and is announced
to the room after the commit.
"""

from datetime import datetime, timedelta
from uuid import UUID

from django.db import transaction
from django.db.models import F

from apps.core import clock
from apps.games.engines import is_scored
from apps.games.exceptions import NotAllowedInThisGame, NotAPlayer, NotHost
from apps.games.models import GamePlayer, GameQuestion, GameSession
from apps.games.presence import online_player_ids
from apps.games.realtime import announce_change
from apps.games.rooms import players_in
from apps.games.services import ANSWER_GRACE, current_question, open_question, record_answer
from apps.quizzes.models import Quiz

#: How long the correct answer and the answer distribution stay on screen.
REVEAL_TIME = timedelta(seconds=6)
#: How long the standings stay on screen between two questions.
LEADERBOARD_TIME = timedelta(seconds=5)
#: Phases the host may end early.
SKIPPABLE = (GameSession.State.QUESTION_ENDED, GameSession.State.LEADERBOARD)

State = GameSession.State


def deadline(session: GameSession) -> datetime | None:
    """When the room moves on by itself (None: it waits for people — lobby, or over)."""
    if not session.is_live:
        return None
    if session.state == State.QUESTION_ACTIVE:
        return current_question(session).ends_at + ANSWER_GRACE
    if session.state in (State.COUNTDOWN, State.QUESTION_ENDED, State.LEADERBOARD):
        return session.phase_ends_at
    return None


def advance_due(session_id: UUID | str) -> bool:
    """Performs the transitions whose deadline has passed. Safe to call any time, from anywhere."""
    session = GameSession.objects.get(pk=session_id)
    due = deadline(session)
    if due is None or clock.utc_now() < due:
        return False  # the common case, without taking the lock
    with transaction.atomic():
        session = GameSession.objects.select_for_update().get(pk=session_id)
        changed = _run_due(session, clock.utc_now())
        if changed:
            _save(session)
    return changed


@transaction.atomic
def skip(session_id: UUID, player: GamePlayer, *, after: int, phase: str) -> None:
    """
    The host ends the reveal or the leaderboard of question `after` now.

    Safe to repeat: when the room has already left that phase (by its deadline or an
    earlier request), nothing happens.
    """
    session = GameSession.objects.select_for_update().get(pk=session_id)
    if not session.is_live:
        raise NotAllowedInThisGame
    if not GamePlayer.objects.filter(pk=player.pk, is_host=True, left_at__isnull=True).exists():
        raise NotHost
    now = clock.utc_now()
    changed = _run_due(session, now)
    if session.state == phase and phase in SKIPPABLE and session.current_number == after:
        changed = _step(session, now, force=True) or changed
    if changed:
        _save(session)


def submit_answer(session_id: UUID, player: GamePlayer, number: int, option_id: UUID) -> None:
    advance_due(session_id)  # an expired question is closed before the answer is judged
    with transaction.atomic():
        now = clock.utc_now()
        session = GameSession.objects.select_for_update().get(pk=session_id)
        if not session.is_live:
            raise NotAllowedInThisGame
        player.refresh_from_db()
        if not player.plays or player.left_at is not None:
            raise NotAPlayer
        question = record_answer(session, player, number, option_id, now)
        if _everyone_answered(session, question, now):
            _close_question(session, question, now)
        _save(session)  # the answered count changed for everyone


def close_if_everyone_answered(session_id: UUID | str) -> None:
    """After someone left or went offline: the others may all have answered already."""
    with transaction.atomic():
        session = GameSession.objects.select_for_update().get(pk=session_id)
        if not session.is_live or session.state != State.QUESTION_ACTIVE:
            return
        now = clock.utc_now()
        question = current_question(session)
        if _everyone_answered(session, question, now):
            _close_question(session, question, now)
            _save(session)


def _everyone_answered(session: GameSession, question: GameQuestion, now: datetime) -> bool:
    """Every connected player answered (nobody waits for a player who is offline)."""
    if not question.answers.exists():
        return False
    connected = online_player_ids(session.pk, now)
    waiting = players_in(session).filter(pk__in=connected).exclude(answers__question=question)
    return not waiting.exists()


def _run_due(session: GameSession, now: datetime) -> bool:
    changed = False
    # Each step starts the next phase at `now`, so one call rarely takes more than one step.
    for _ in range(4):
        if not _step(session, now):
            break
        changed = True
    return changed


def _step(session: GameSession, now: datetime, *, force: bool = False) -> bool:
    """One transition if its deadline passed (or the host forces it). True if it moved on."""
    if session.state == State.QUESTION_ACTIVE:
        question = current_question(session)
        if not force and now <= question.ends_at + ANSWER_GRACE:
            return False
        _close_question(session, question, now)
        return True
    if session.state not in (State.COUNTDOWN, State.QUESTION_ENDED, State.LEADERBOARD):
        return False
    if not force and now < session.phase_ends_at:
        return False
    if session.state == State.QUESTION_ENDED and session.current_number >= session.question_count:
        _finish(session, now)
    elif session.state == State.QUESTION_ENDED and is_scored(session.mode):
        session.state = State.LEADERBOARD
        session.phase_ends_at = now + LEADERBOARD_TIME
    else:  # the next question opens now, with its full time
        session.current_number += 1
        session.state = State.QUESTION_ACTIVE
        session.phase_ends_at = None
        open_question(current_question(session), now)
    return True


def _close_question(session: GameSession, question: GameQuestion, now: datetime) -> None:
    question.closed_at = now
    question.save(update_fields=["closed_at"])
    session.state = State.QUESTION_ENDED
    session.phase_ends_at = now + REVEAL_TIME


def _finish(session: GameSession, now: datetime) -> None:
    session.state = State.FINISHED
    session.finished_at = now
    session.phase_ends_at = None
    if session.quiz_id:
        # Only completed games count as plays (trending/popular use this).
        Quiz.objects.filter(pk=session.quiz_id).update(play_count=F("play_count") + 1)


def _save(session: GameSession) -> None:
    session.seq += 1
    session.save(
        update_fields=[
            "state",
            "current_number",
            "phase_ends_at",
            "finished_at",
            "seq",
            "updated_at",
        ]
    )
    announce_change(session.pk)
