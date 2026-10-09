"""
Game state as clients see it. Correct answers and explanations appear only
after a question has ended (`result`) or the game is over (`summary`).
"""

from datetime import datetime

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.accounts.avatars import AVATARS, get_avatar, random_avatar_key
from apps.accounts.validators import clean_display_name
from apps.core import clock
from apps.games.engines import ModeEngine, engine_for
from apps.games.models import GamePlayer, GameQuestion, GameSession, PlayerAnswer
from apps.games.rooms import min_players_for
from apps.games.services import current_question

State = GameSession.State


class SoloStartSerializer(serializers.Serializer):
    quiz = serializers.SlugField(max_length=90)


class AnswerSerializer(serializers.Serializer):
    question = serializers.IntegerField(min_value=1)
    option = serializers.UUIDField()


class AdvanceSerializer(serializers.Serializer):
    after = serializers.IntegerField(min_value=1)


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
    duration = session.finished_at - session.started_at
    return {
        "score": player.score,
        "correct_count": player.correct_count,
        "question_count": session.question_count,
        "duration_seconds": round(duration.total_seconds()),
        "questions": review,
    }


def _room(session: GameSession) -> dict | None:
    if not session.is_live:
        return None
    return {
        "code": session.room_code,
        "max_players": session.max_players,
        "min_players": min_players_for(session.mode),
        "countdown_ends_at": _iso(session.countdown_ends_at),
    }


def _players(session: GameSession) -> list[dict]:
    if not session.is_live:
        return []
    return [
        {
            "id": str(other.pk),
            "nickname": other.display_name,
            "avatar": get_avatar(other.avatar).as_dict(),
            "is_host": other.is_host,
            "online": other.online,
        }
        for other in session.players.filter(left_at__isnull=True)
    ]


def game_state(session: GameSession, player: GamePlayer) -> dict:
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
        "question": None,
        "result": None,
        "summary": None,
        # Live rooms only (null / empty for solo games).
        "room": _room(session),
        "players": _players(session),
        "me": {"id": str(player.pk), "is_host": player.is_host, "left": player.left_at is not None},
    }
    if session.state in (State.QUESTION_ACTIVE, State.QUESTION_ENDED):
        engine = engine_for(session.mode)
        question = current_question(session)
        data["question"] = {
            "number": question.number,
            **engine.question_view(question.content),
            "started_at": _iso(question.started_at),
            "ends_at": _iso(question.ends_at),
        }
        if session.state == State.QUESTION_ENDED:
            answer = question.answers.filter(player=player).first()
            data["result"] = _result(engine, question, answer)
    elif session.state == State.FINISHED:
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
