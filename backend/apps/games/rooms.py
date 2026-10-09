"""
Live rooms: host a room, join it with a 6-digit code, start, leave, socket auth.

The same rules as solo games apply: each change locks the session row, checks
the state, bumps `seq` and — once committed — tells the room's WebSocket group
so every connected player receives the new state (apps.games.realtime).
"""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from django.db import IntegrityError, transaction

from apps.core import clock
from apps.games.engines import snapshot_question
from apps.games.exceptions import (
    GameAlreadyStarted,
    GameOver,
    NicknameTaken,
    NotAllowedInThisGame,
    NotEnoughPlayers,
    NotHost,
    NotLivePlayable,
    QuizNotPlayable,
    RoomFull,
    RoomNotFound,
)
from apps.games.models import GamePlayer, GameQuestion, GameSession
from apps.games.realtime import announce_change
from apps.games.services import hash_player_token, quiz_info
from apps.quizzes.models import Quiz
from apps.quizzes.modes import rules_for

ROOM_CODE_LENGTH = 6
DEFAULT_MAX_PLAYERS = 20
#: A live room needs company, even for modes that can be played alone.
MIN_LIVE_PLAYERS = 2
#: The name of a host who runs the game on a shared screen and gave none.
SCREEN_HOST_NAME = "Host"
#: From "start" until the first question opens.
COUNTDOWN = timedelta(seconds=3)
#: A lobby nobody started within this time is closed when someone tries to join it.
LOBBY_TTL = timedelta(hours=12)

State = GameSession.State

# WebSocket close codes (docs/realtime-protocol.md).
CLOSE_NOT_AUTHENTICATED = 4401
CLOSE_NOT_ALLOWED = 4403
CLOSE_NOT_FOUND = 4404


def min_players_for(mode: str) -> int:
    return max(MIN_LIVE_PLAYERS, rules_for(mode).min_players)


def new_room_code() -> str:
    return f"{secrets.randbelow(10**ROOM_CODE_LENGTH):0{ROOM_CODE_LENGTH}d}"


@dataclass(frozen=True, slots=True)
class Seat:
    session: GameSession
    player: GamePlayer
    #: Returned to the client once; only its hash is stored.
    token: str


def _add_player(
    session: GameSession, *, user, nickname: str, avatar: str, is_host: bool, plays: bool = True
) -> Seat:
    token = secrets.token_urlsafe(32)
    player = GamePlayer.objects.create(
        session=session,
        user=user if user is not None and user.is_authenticated else None,
        display_name=nickname,
        avatar=avatar,
        is_host=is_host,
        plays=plays,
        token_hash=hash_player_token(token),
    )
    return Seat(session=session, player=player, token=token)


def _open_room(quiz: Quiz, question_count: int, now: datetime) -> GameSession:
    # A code is free if no open room uses it; the partial unique constraint decides.
    for _ in range(10):
        try:
            with transaction.atomic():
                return GameSession.objects.create(
                    kind=GameSession.Kind.LIVE,
                    mode=quiz.game_mode,
                    state=State.LOBBY,
                    quiz=quiz,
                    quiz_info=quiz_info(quiz),
                    question_count=question_count,
                    current_number=0,
                    room_code=new_room_code(),
                    max_players=DEFAULT_MAX_PLAYERS,
                    started_at=now,
                )
        except IntegrityError:
            continue
    raise RuntimeError("No free room code found")  # 10 collisions in a million codes


@transaction.atomic
def create_room(quiz: Quiz, *, user, nickname: str, avatar: str, plays: bool = True) -> Seat:
    """
    The caller hosts. `plays=False`: a shared screen (e.g. the web host page) that runs the
    game for everyone without answering itself.
    """
    if not rules_for(quiz.game_mode).live_playable:
        raise NotLivePlayable
    questions = list(quiz.questions.prefetch_related("options"))
    if not questions:
        raise QuizNotPlayable
    session = _open_room(quiz, len(questions), clock.utc_now())
    GameQuestion.objects.bulk_create(
        GameQuestion(
            session=session,
            number=number,
            question=question,
            content=snapshot_question(question),
        )
        for number, question in enumerate(questions, start=1)
    )
    return _add_player(
        session, user=user, nickname=nickname, avatar=avatar, is_host=True, plays=plays
    )


def players_in(session: GameSession):
    """The players who answer (a screen host doesn't), still in the room."""
    return session.players.filter(left_at__isnull=True, plays=True)


def _bump(session: GameSession, *fields: str) -> None:
    session.seq += 1
    session.save(update_fields=[*fields, "seq", "updated_at"])
    announce_change(session.pk)


def join_room(code: str, *, user, nickname: str, avatar: str) -> Seat:
    with transaction.atomic():
        session = (
            GameSession.objects.select_for_update()
            .filter(kind=GameSession.Kind.LIVE, room_code=code, state__in=GameSession.ACTIVE_STATES)
            .first()
        )
        if session is None:
            raise RoomNotFound
        if session.state != State.LOBBY:
            raise GameAlreadyStarted
        now = clock.utc_now()
        stale = session.started_at < now - LOBBY_TTL
        if stale:
            # Nobody started it for hours: close it instead of letting strangers in.
            session.state = State.ABANDONED
            session.finished_at = now
            _bump(session, "state", "finished_at")
        else:
            if players_in(session).count() >= session.max_players:
                raise RoomFull
            present = session.players.filter(left_at__isnull=True)
            if present.filter(display_name__iexact=nickname).exists():
                raise NicknameTaken
            seat = _add_player(session, user=user, nickname=nickname, avatar=avatar, is_host=False)
            _bump(session)
    if stale:
        raise RoomNotFound  # after the commit, so the room really is closed
    return seat


def _locked_live_session(session_id: UUID) -> GameSession:
    session = GameSession.objects.select_for_update().get(pk=session_id)
    if not session.is_live:
        raise NotAllowedInThisGame
    return session


@transaction.atomic
def start_room(session_id: UUID, player: GamePlayer) -> None:
    """Host only. Safe to repeat: a started room stays started."""
    session = _locked_live_session(session_id)
    if not GamePlayer.objects.filter(pk=player.pk, is_host=True, left_at__isnull=True).exists():
        raise NotHost
    if session.state == State.COUNTDOWN:
        return
    if session.is_over:
        raise GameOver
    if session.state != State.LOBBY:
        raise GameAlreadyStarted
    if players_in(session).count() < min_players_for(session.mode):
        raise NotEnoughPlayers

    now = clock.utc_now()
    session.state = State.COUNTDOWN
    session.phase_ends_at = now + COUNTDOWN
    _bump(session, "state", "phase_ends_at")


@transaction.atomic
def leave_room(session_id: UUID, player: GamePlayer) -> None:
    """A player leaves for good. When the host leaves, the room closes for everyone."""
    session = _locked_live_session(session_id)
    player.refresh_from_db()
    if player.left_at is not None:
        return
    now = clock.utc_now()
    player.left_at = now
    player.save(update_fields=["left_at", "updated_at"])
    fields = []
    if player.is_host and not session.is_over:
        session.state = State.ABANDONED
        session.finished_at = now
        session.phase_ends_at = None
        fields = ["state", "finished_at", "phase_ends_at"]
    _bump(session, *fields)


# --- WebSocket auth (called by apps.games.consumers) ----------------------------------


def authenticate_socket(session_id: UUID | str, token: str) -> tuple[UUID | None, int | None]:
    """The player behind a socket's token, or the close code to answer with."""
    session = GameSession.objects.filter(pk=session_id).first()
    if session is None:
        return None, CLOSE_NOT_FOUND
    player = session.players.filter(token_hash=hash_player_token(token)).first()
    if player is None:
        return None, CLOSE_NOT_AUTHENTICATED
    if not session.is_live or player.left_at is not None:
        return None, CLOSE_NOT_ALLOWED
    return player.pk, None
