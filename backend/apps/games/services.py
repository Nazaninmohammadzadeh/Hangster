"""
Game lifecycle, server-authoritative: start, answer, advance, finish, abandon.

Every transition locks the session row (SELECT … FOR UPDATE), checks the
current state, writes the new one and increments `seq`. Deadlines are data:
any request that touches a session after a question's deadline closes it, so a
question can never stay open (or accept a late answer) because a client went away.
"""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import F

from apps.core import clock
from apps.games.engines import ENGINES, engine_for, snapshot_question
from apps.games.exceptions import (
    AlreadyAnswered,
    GameOver,
    NotAllowedInThisGame,
    NotCurrentQuestion,
    NotSoloPlayable,
    QuizNotPlayable,
    TooLate,
)
from apps.games.models import GamePlayer, GameQuestion, GameSession, PlayerAnswer
from apps.games.realtime import announce_change
from apps.quizzes.models import Quiz
from apps.quizzes.modes import rules_for
from apps.quizzes.serializers import CategoryRefSerializer, cover_of

#: Answers may arrive this long after `ends_at`: the trip from the phone to the server.
#: Clients stop accepting taps at `ends_at`.
ANSWER_GRACE = timedelta(milliseconds=750)
GUEST_NAME = "Guest"

State = GameSession.State


def hash_player_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def is_solo_playable(mode: str) -> bool:
    return rules_for(mode).solo_playable and mode in ENGINES


def quiz_info(quiz: Quiz) -> dict:
    """What a game (and its history) keeps of the quiz, even if the quiz changes later."""
    return {
        "slug": quiz.slug,
        "title": quiz.title,
        "cover": cover_of(quiz),
        "category": CategoryRefSerializer(quiz.category).data,
    }


@dataclass(frozen=True, slots=True)
class SoloStart:
    session: GameSession
    player: GamePlayer
    #: Returned to the client once; only its hash is stored.
    token: str


@transaction.atomic
def start_solo_game(quiz: Quiz, user=None) -> SoloStart:
    if not is_solo_playable(quiz.game_mode):
        raise NotSoloPlayable
    questions = list(quiz.questions.prefetch_related("options"))
    if not questions:
        raise QuizNotPlayable

    now = clock.utc_now()
    session = GameSession.objects.create(
        kind=GameSession.Kind.SOLO,
        mode=quiz.game_mode,
        state=State.QUESTION_ACTIVE,
        quiz=quiz,
        quiz_info=quiz_info(quiz),
        question_count=len(questions),
        started_at=now,
    )
    signed_in = user is not None and user.is_authenticated
    token = secrets.token_urlsafe(32)
    player = GamePlayer.objects.create(
        session=session,
        user=user if signed_in else None,
        display_name=user.profile.display_name if signed_in else GUEST_NAME,
        token_hash=hash_player_token(token),
    )
    GameQuestion.objects.bulk_create(
        GameQuestion(
            session=session,
            number=number,
            question=question,
            content=snapshot_question(question),
        )
        for number, question in enumerate(questions, start=1)
    )
    open_question(session.questions.get(number=1), now)
    return SoloStart(session=session, player=player, token=token)


def refresh_session(session_id: UUID) -> GameSession:
    """The session as of now: an open question whose deadline passed is closed first."""
    _close_expired_question(session_id)
    return GameSession.objects.get(pk=session_id)


def submit_answer(session_id: UUID, player: GamePlayer, number: int, option_id: UUID) -> None:
    """Solo games (live rooms: apps.games.live.submit_answer)."""
    _close_expired_question(session_id)  # a timeout is committed before the answer is judged

    with transaction.atomic():
        now = clock.utc_now()
        session = GameSession.objects.select_for_update().get(pk=session_id)
        if session.is_over:
            raise GameOver
        if session.is_live:
            raise NotAllowedInThisGame
        question = record_answer(session, player, number, option_id, now)
        if not session.players.exclude(answers__question=question).exists():
            _end_question(session, question, now)  # everyone answered (always, in solo)


def record_answer(
    session: GameSession, player: GamePlayer, number: int, option_id: UUID, now: datetime
) -> GameQuestion:
    """
    Judges and stores one answer, server-side: the current question, one answer per player,
    before the deadline (+ grace), points by the mode's engine. The caller holds the session
    row lock.
    """
    if session.is_over:
        raise GameOver
    if number != session.current_number:
        raise NotCurrentQuestion
    question = current_question(session)
    if question.answers.filter(player=player).exists():
        raise AlreadyAnswered
    if session.state != State.QUESTION_ACTIVE or now > question.ends_at + ANSWER_GRACE:
        raise TooLate

    engine = engine_for(session.mode)
    is_correct = engine.check_answer(question.content, option_id)
    elapsed_ms = max(0, (now - question.started_at) // timedelta(milliseconds=1))
    points = engine.score(question.content, is_correct, elapsed_ms)
    try:
        with transaction.atomic():
            PlayerAnswer.objects.create(
                question=question,
                player=player,
                option_id=option_id,
                received_at=now,
                elapsed_ms=elapsed_ms,
                is_correct=is_correct,
                points=points,
            )
    except IntegrityError as error:  # a concurrent duplicate won the race
        raise AlreadyAnswered from error
    GamePlayer.objects.filter(pk=player.pk).update(
        score=F("score") + points,
        correct_count=F("correct_count") + (1 if is_correct else 0),
    )
    return question


@transaction.atomic
def advance(session_id: UUID, after_number: int) -> None:
    """
    Next question (or the end) after question `after_number` has ended.

    Safe to repeat: a retried or stale request (the session already moved on) changes nothing.
    """
    now = clock.utc_now()
    session = GameSession.objects.select_for_update().get(pk=session_id)
    if session.is_live:
        raise NotAllowedInThisGame  # live rooms move on by themselves (apps.games.live)
    if session.state == State.QUESTION_ACTIVE:
        _close_if_expired(session, current_question(session), now)
    if session.state != State.QUESTION_ENDED or session.current_number != after_number:
        return

    if session.current_number >= session.question_count:
        session.state = State.FINISHED
        session.finished_at = now
        session.seq += 1
        session.save(update_fields=["state", "finished_at", "seq", "updated_at"])
        if session.quiz_id:
            # Only completed games count as plays (trending/popular use this).
            Quiz.objects.filter(pk=session.quiz_id).update(play_count=F("play_count") + 1)
        return

    session.current_number += 1
    session.state = State.QUESTION_ACTIVE
    session.seq += 1
    session.save(update_fields=["current_number", "state", "seq", "updated_at"])
    open_question(current_question(session), now)


@transaction.atomic
def abandon(session_id: UUID) -> None:
    session = GameSession.objects.select_for_update().get(pk=session_id)
    if session.is_live:
        raise NotAllowedInThisGame  # players leave live rooms (apps.games.rooms.leave_room)
    if session.is_over:
        return
    session.state = State.ABANDONED
    session.finished_at = clock.utc_now()
    session.seq += 1
    session.save(update_fields=["state", "finished_at", "seq", "updated_at"])


def cancel_unfinished_games(quiz_ids: list[UUID]) -> int:
    """The quizzes were removed: their open games and rooms end (finished ones stay in history)."""
    sessions = GameSession.objects.filter(quiz_id__in=quiz_ids, state__in=GameSession.ACTIVE_STATES)
    session_ids = list(sessions.values_list("pk", flat=True))
    now = clock.utc_now()
    count = GameSession.objects.filter(pk__in=session_ids).update(
        state=State.CANCELLED, finished_at=now, seq=F("seq") + 1, updated_at=now
    )
    for session_id in session_ids:
        announce_change(session_id)  # players in a room learn it at once
    return count


def current_question(session: GameSession) -> GameQuestion:
    return session.questions.get(number=session.current_number)


def open_question(question: GameQuestion, now: datetime) -> None:
    question.started_at = now
    question.ends_at = now + timedelta(seconds=question.content["time_limit_seconds"])
    question.save(update_fields=["started_at", "ends_at"])


def _end_question(session: GameSession, question: GameQuestion, now: datetime) -> None:
    question.closed_at = now
    question.save(update_fields=["closed_at"])
    session.state = State.QUESTION_ENDED
    session.seq += 1
    session.save(update_fields=["state", "seq", "updated_at"])


def _close_if_expired(session: GameSession, question: GameQuestion, now: datetime) -> bool:
    if session.state != State.QUESTION_ACTIVE or now <= question.ends_at + ANSWER_GRACE:
        return False
    _end_question(session, question, now)  # nobody answered in time: a timeout
    return True


def _close_expired_question(session_id: UUID) -> None:
    session = GameSession.objects.get(pk=session_id)
    if session.is_live or session.state != State.QUESTION_ACTIVE:
        return  # live rooms: apps.games.live.advance_due
    if clock.utc_now() <= current_question(session).ends_at + ANSWER_GRACE:
        return
    with transaction.atomic():
        session = GameSession.objects.select_for_update().get(pk=session_id)
        if session.state == State.QUESTION_ACTIVE:  # re-check under the lock
            _close_if_expired(session, current_question(session), clock.utc_now())
