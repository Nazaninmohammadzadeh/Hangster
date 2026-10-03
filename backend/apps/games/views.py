from django.http import Http404
from rest_framework import exceptions
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.games import services
from apps.games.auth import resolve_player
from apps.games.exceptions import GameRuleError
from apps.games.models import GamePlayer, GameSession
from apps.games.serializers import (
    AdvanceSerializer,
    AnswerSerializer,
    GameHistoryItemSerializer,
    SoloStartSerializer,
    game_state,
)
from apps.games.throttling import GameActionThrottle, GameStartThrottle
from apps.quizzes.models import Quiz
from apps.quizzes.selectors import get_visible_quiz


class GameRulesMixin:
    """Game rule violations become API errors with their status and stable code."""

    def handle_exception(self, exc):
        if isinstance(exc, GameRuleError):
            api_error = exceptions.APIException(exc.message, code=exc.code)
            api_error.status_code = exc.status
            exc = api_error
        return super().handle_exception(exc)


class PlayerGameView(GameRulesMixin, APIView):
    """A request about one game by one of its players (player token or signed-in owner)."""

    permission_classes = [AllowAny]
    throttle_classes = [GameActionThrottle]

    def get_player(self, session_id) -> tuple[GameSession, GamePlayer]:
        session = GameSession.objects.filter(pk=session_id).first()
        player = resolve_player(self.request, session) if session else None
        if player is None:
            raise Http404  # also for other people's games: their existence stays private
        return session, player

    def respond(self, session: GameSession, player: GamePlayer) -> Response:
        session.refresh_from_db()
        player.refresh_from_db()
        return Response(game_state(session, player))


class SoloGameStartView(GameRulesMixin, APIView):
    """Start a solo game of a published quiz. Signed in or not (guests get a player token)."""

    permission_classes = [AllowAny]
    throttle_classes = [GameStartThrottle]

    def post(self, request):
        serializer = SoloStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        quiz = get_visible_quiz(serializer.validated_data["quiz"], request.user)
        if quiz is None or quiz.status != Quiz.Status.PUBLISHED:
            raise Http404
        start = services.start_solo_game(quiz, request.user)
        return Response(
            {"player_token": start.token, "game": game_state(start.session, start.player)},
            status=201,
        )


class GameDetailView(PlayerGameView):
    def get(self, request, session_id):
        session, player = self.get_player(session_id)
        services.refresh_session(session.pk)
        return self.respond(session, player)


class GameAnswerView(PlayerGameView):
    def post(self, request, session_id):
        session, player = self.get_player(session_id)
        serializer = AnswerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.submit_answer(
            session.pk,
            player,
            serializer.validated_data["question"],
            serializer.validated_data["option"],
        )
        return self.respond(session, player)


class GameNextView(PlayerGameView):
    def post(self, request, session_id):
        session, player = self.get_player(session_id)
        serializer = AdvanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.advance(session.pk, serializer.validated_data["after"])
        return self.respond(session, player)


class GameAbandonView(PlayerGameView):
    def post(self, request, session_id):
        session, player = self.get_player(session_id)
        services.abandon(session.pk)
        return self.respond(session, player)


class GameHistoryView(ListAPIView):
    """The signed-in player's finished games, newest first."""

    permission_classes = [IsAuthenticated]
    serializer_class = GameHistoryItemSerializer

    def get_queryset(self):
        return (
            GamePlayer.objects.filter(
                user=self.request.user, session__state=GameSession.State.FINISHED
            )
            .select_related("session")
            .order_by("-session__finished_at")
        )
