"""
Game state as clients see it. Correct answers and explanations appear only
after a question has ended (`result`) or the game is over (`summary`).
"""

from collections import Counter
from datetime import datetime
from uuid import UUID

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.accounts.avatars import AVATARS, get_avatar, random_avatar_key
from apps.accounts.validators import clean_display_name
from apps.core import clock
from apps.games.engines import ModeEngine, engine_for
from apps.games.live import SKIPPABLE
from apps.games.models import GamePlayer, GameQuestion, GameSession, PlayerAnswer
from apps.games.presence import online_player_ids
from apps.games.rooms import SCREEN_HOST_NAME, min_players_for, players_in
from apps.games.services import current_question

State = GameSession.State


class SoloStartSerializer(serializers.Serializer):
    quiz = serializers.SlugField(max_length=90)


class AnswerSerializer(serializers.Serializer):
    question = serializers.IntegerField(min_value=1)
    option = serializers.UUIDField()


class AdvanceSerializer(serializers.Serializer):
    after = serializers.IntegerField(min_value=1)
    #: Live rooms: the phase the host ends early (`question_ended` or `leaderboard`).
    phase = serializers.ChoiceField(choices=[state.value for state in SKIPPABLE], required=False)


class RoomIdentitySerializer(serializers.Serializer):
    """Name and avatar in a room; signed-in players default to their profile's."""

    nickname = serializers.CharField(
        required=False, allow_blank=True, max_length=60, trim_whitespace=False
    )
    avatar = serializers.ChoiceField(choices=[avatar.key for avatar in AVATARS], required=False)

    def validate_nickname(self, value: str) -> str:
        try:
            return clean_display_name(value)
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.messages[0], code=error.code) from error

    def validate(self, data: dict) -> dict:
        user = self.context.get("user")
        profile = user.profile if user is not None and user.is_authenticated else None
        if "nickname" not in data:
            if profile is None:
                raise serializers.ValidationError(
                    {"nickname": serializers.ErrorDetail("Choose a name.", code="required")}
                )
            data["nickname"] = profile.display_name
        if "avatar" not in data:
            data["avatar"] = profile.avatar if profile is not None else random_avatar_key()
        return data


class HostRoomSerializer(RoomIdentitySerializer):
    quiz = serializers.SlugField(max_length=90)
    #: False: the host runs the game on a shared screen and doesn't answer.
    plays = serializers.BooleanField(default=True)

    def validate(self, data: dict) -> dict:
        if not data["plays"] and "nickname" not in data:
            data["nickname"] = SCREEN_HOST_NAME
        return super().validate(data)


class JoinRoomSerializer(RoomIdentitySerializer):
    code = serializers.CharField(max_length=10)

    def validate_code(self, value: str) -> str:
        code = value.strip().replace(" ", "")
        if not (len(code) == 6 and code.isdigit()):
            raise serializers.ValidationError("Enter the 6-digit code.", code="invalid_room_code")
        return code


def _iso(value: datetime | None) -> str | None:
    return clock.to_iso(value) if value else None


def _result(engine: ModeEngine, question: GameQuestion, answer: PlayerAnswer | None) -> dict:
    if answer is None:
        outcome = "timeout"
    elif answer.is_correct:
        outcome = "correct"
    else:
        outcome = "wrong"
    return {
        "outcome": outcome,
        "selected_option": str(answer.option_id) if answer else None,
        "points": answer.points if answer else 0,
        **engine.reveal(question.content),
    }


def _summary(engine: ModeEngine, session: GameSession, player: GamePlayer) -> dict:
    answers = {answer.question_id: answer for answer in player.answers.all()}
    review = []
    for question in session.questions.all():
        view = engine.question_view(question.content)
        review.append(
            {
                "number": question.number,
                "text": view["text"],
                "options": view["options"],
                **_result(engine, question, answers.get(question.id)),
            }
        )
    # A live game is timed from its first question, not from opening the lobby.
    first = session.questions.first()
    began = first.started_at if session.is_live and first and first.started_at else None
    duration = session.finished_at - (began or session.started_at)
    return {
        "score": player.score,
        "correct_count": player.correct_count,
        "question_count": session.question_count,
        "duration_seconds": round(duration.total_seconds()),
        "questions": review,
    }


def _person(player: GamePlayer, online: set[UUID]) -> dict:
    return {
        "id": str(player.pk),
        "nickname": player.display_name,
        "avatar": get_avatar(player.avatar).as_dict(),
        "is_host": player.is_host,
        "online": player.pk in online,
    }


def _room(session: GameSession, online: set[UUID]) -> dict | None:
    if not session.is_live:
        return None
    host = session.players.filter(is_host=True).first()
    return {
        "code": session.room_code,
        "max_players": session.max_players,
        "min_players": min_players_for(session.mode),
        "host": {**_person(host, online), "plays": host.plays} if host else None,
    }


def _players(session: GameSession, online: set[UUID]) -> list[dict]:
    if not session.is_live:
        return []
    return [_person(player, online) for player in players_in(session)]


def _reveal(engine: ModeEngine, question: GameQuestion, answers: list[PlayerAnswer]) -> dict:
    """What everyone sees once a live question ended: the answer and how the room answered."""
    counts = Counter(answer.option_id for answer in answers)
    return {
        **engine.reveal(question.content),
        "distribution": [
            {"option_id": option["id"], "count": counts.get(UUID(option["id"]), 0)}
            for option in question.content["options"]
        ],
    }


def _standings(session: GameSession) -> list[dict]:
    """The players still in the room by score; `delta`: their points for the last question."""
    players = list(players_in(session).order_by("-score", "display_name"))
    last = dict(
        PlayerAnswer.objects.filter(
            question__session=session, question__number=session.current_number
        ).values_list("player_id", "points")
    )
    standings = []
    for index, player in enumerate(players):
        tied = index > 0 and players[index - 1].score == player.score
        standings.append(
            {
                "id": str(player.pk),
                "nickname": player.display_name,
                "avatar": get_avatar(player.avatar).as_dict(),
                "score": player.score,
                "delta": last.get(player.pk, 0),
                "rank": standings[-1]["rank"] if tied else index + 1,
            }
        )
    return standings


def _question(
    engine: ModeEngine,
    session: GameSession,
    question: GameQuestion,
    answers: list[PlayerAnswer],
    mine: PlayerAnswer | None,
) -> dict:
    return {
        "number": question.number,
        **engine.question_view(question.content),
        "started_at": _iso(question.started_at),
        "ends_at": _iso(question.ends_at),
        # Only this player's own choice: nobody sees what others chose before the end.
        "selected_option": str(mine.option_id) if mine else None,
        "answered_count": len(answers),
        "player_count": players_in(session).count() if session.is_live else 1,
    }


def game_state(session: GameSession, player: GamePlayer) -> dict:
    online = online_player_ids(session.pk) if session.is_live else set()
    data = {
        "id": str(session.id),
        "kind": session.kind,
        "mode": session.mode,
        "state": session.state,
        "seq": session.seq,
        "quiz": session.quiz_info,
        "question_count": session.question_count,
        "question_number": session.current_number,
        "score": player.score,
        "correct_count": player.correct_count,
        "started_at": _iso(session.started_at),
        "finished_at": _iso(session.finished_at),
        # Clients estimate their clock offset from this; the device clock is never the truth.
        "server_time": clock.server_now_iso(),
        # Live rooms: when the room moves on by itself (countdown, reveal, leaderboard).
        "phase_ends_at": _iso(session.phase_ends_at),
        "question": None,
        "result": None,
        "reveal": None,
        "standings": None,
        "summary": None,
        # Live rooms only (null / empty for solo games).
        "room": _room(session, online),
        "players": _players(session, online),
        "me": {
            "id": str(player.pk),
            "is_host": player.is_host,
            "plays": player.plays,
            "left": player.left_at is not None,
        },
    }
    if session.state in (State.QUESTION_ACTIVE, State.QUESTION_ENDED):
        engine = engine_for(session.mode)
        question = current_question(session)
        # One read of the answers. (A solo answer ends its question: an open one has none.)
        ended = session.state == State.QUESTION_ENDED
        answers = list(question.answers.all()) if session.is_live or ended else []
        mine = next((answer for answer in answers if answer.player_id == player.pk), None)
        data["question"] = _question(engine, session, question, answers, mine)
        if ended:
            if player.plays:
                data["result"] = _result(engine, question, mine)
            if session.is_live:
                data["reveal"] = _reveal(engine, question, answers)
    if session.is_live and session.state in (State.LEADERBOARD, State.FINISHED):
        data["standings"] = _standings(session)
    if session.state == State.FINISHED and player.plays:
        data["summary"] = _summary(engine_for(session.mode), session, player)
    return data


class GameHistoryItemSerializer(serializers.ModelSerializer):
    """A finished game in the player's history (GamePlayer rows of the signed-in user)."""

    id = serializers.UUIDField(source="session.id")
    mode = serializers.CharField(source="session.mode")
    quiz = serializers.JSONField(source="session.quiz_info")
    question_count = serializers.IntegerField(source="session.question_count")
    finished_at = serializers.SerializerMethodField()

    class Meta:
        model = GamePlayer
        fields = ["id", "mode", "quiz", "score", "correct_count", "question_count", "finished_at"]

    def get_finished_at(self, player: GamePlayer) -> str | None:
        return _iso(player.session.finished_at)
