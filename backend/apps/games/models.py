"""
Game sessions (docs/game-engine.md).

A session is one play-through of a quiz: solo, or a live room that players join
with a 6-digit code. The questions are copied into the session when it starts
(`GameQuestion.content`), so editing or deleting the quiz later never changes a
game in progress or its history.
"""

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel
from apps.quizzes.models import Question, Quiz
from apps.quizzes.modes import GameMode


class GameSession(TimeStampedModel):
    class Kind(models.TextChoices):
        SOLO = "solo", "Solo"
        LIVE = "live", "Live room"

    class State(models.TextChoices):
        #: Live rooms: players join with the code until the host starts.
        LOBBY = "lobby", "Lobby"
        #: Live rooms: started; the first question opens at `phase_ends_at`.
        COUNTDOWN = "countdown", "Countdown"
        QUESTION_ACTIVE = "question_active", "Question active"
        QUESTION_ENDED = "question_ended", "Question ended"
        #: Live rooms: the standings between two questions.
        LEADERBOARD = "leaderboard", "Leaderboard"
        FINISHED = "finished", "Finished"
        #: The player quit (solo) or the host closed the room (live).
        ABANDONED = "abandoned", "Abandoned"
        #: Ended by the platform: the quiz was removed (archived) while the game was running.
        CANCELLED = "cancelled", "Cancelled"

    #: States in which a room code is taken.
    ACTIVE_STATES = (
        State.LOBBY,
        State.COUNTDOWN,
        State.QUESTION_ACTIVE,
        State.QUESTION_ENDED,
        State.LEADERBOARD,
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    mode = models.CharField(max_length=32, choices=GameMode.choices)
    state = models.CharField(max_length=24, choices=State.choices)
    #: Null once the quiz is deleted; `quiz_info` keeps what the history shows.
    quiz = models.ForeignKey(
        Quiz, null=True, blank=True, on_delete=models.SET_NULL, related_name="game_sessions"
    )
    #: Snapshot: slug, title, cover and category of the quiz when the game started.
    quiz_info = models.JSONField()
    question_count = models.PositiveSmallIntegerField()
    #: 1-based number of the current question (0 while a live room waits in the lobby).
    current_number = models.PositiveSmallIntegerField(default=1)
    #: Incremented on every state change; clients ignore older states (and realtime events).
    seq = models.PositiveIntegerField(default=1)
    #: Live rooms: the 6-digit code players join with (unique among active rooms).
    room_code = models.CharField(max_length=6, blank=True, default="")
    max_players = models.PositiveSmallIntegerField(default=1)
    #: Live rooms: when the server moves on by itself — the end of the countdown, of the
    #: answer reveal or of the leaderboard (open questions use `GameQuestion.ends_at`).
    phase_ends_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-started_at"]
        indexes = [models.Index(fields=["state", "-started_at"], name="game_state_idx")]
        constraints = [
            # The database, not a check-then-insert, keeps codes unique while a room is open.
            models.UniqueConstraint(
                fields=["room_code"],
                condition=Q(
                    kind="live",
                    state__in=[
                        "lobby",
                        "countdown",
                        "question_active",
                        "question_ended",
                        "leaderboard",
                    ],
                ),
                name="active_room_code_unique",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.quiz_info.get('title', '?')} ({self.get_kind_display()}, {self.state})"

    @property
    def is_over(self) -> bool:
        return self.state in (self.State.FINISHED, self.State.ABANDONED, self.State.CANCELLED)

    @property
    def is_live(self) -> bool:
        return self.kind == self.Kind.LIVE


class GamePlayer(TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(GameSession, on_delete=models.CASCADE, related_name="players")
    #: Null for guests. Deleting an account keeps its games (anonymously).
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="game_players",
    )
    #: The nickname other players see.
    display_name = models.CharField(max_length=30)
    #: Preset avatar key (apps.accounts.avatars).
    avatar = models.CharField(max_length=20, blank=True)
    is_host = models.BooleanField(default=False)
    #: False for a host who runs the game on a shared screen without answering.
    plays = models.BooleanField(default=True)
    #: SHA-256 of the player token: the credential for this session's game requests.
    token_hash = models.CharField(max_length=64, unique=True)
    score = models.PositiveIntegerField(default=0)
    correct_count = models.PositiveSmallIntegerField(default=0)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    #: Left the room; no longer listed and cannot reconnect.
    left_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return self.display_name


class GameConnection(models.Model):
    """
    One open WebSocket of a player: the player is online while one of them is fresh.

    Sockets refresh `last_seen_at` with every heartbeat; a socket that died without
    closing (network loss, a server restart) stops refreshing and expires, so presence
    cannot stay stuck on "online".
    """

    #: The consumer's channel-layer name (unique per socket).
    channel_name = models.CharField(max_length=200, primary_key=True)
    player = models.ForeignKey(GamePlayer, on_delete=models.CASCADE, related_name="sockets")
    connected_at = models.DateTimeField()
    last_seen_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["player", "last_seen_at"], name="game_socket_seen_idx")]

    def __str__(self) -> str:
        return f"{self.player} ({self.channel_name})"


class GameQuestion(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(GameSession, on_delete=models.CASCADE, related_name="questions")
    number = models.PositiveSmallIntegerField()
    #: The catalog question it was copied from (null once deleted).
    question = models.ForeignKey(
        Question, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    #: What is played, including the correct answers — never sent while the question is open.
    content = models.JSONField()
    started_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["number"]
        constraints = [
            models.UniqueConstraint(
                fields=["session", "number"], name="game_question_number_unique"
            ),
        ]

    def __str__(self) -> str:
        return f"Q{self.number}: {self.content.get('text', '')}"


class PlayerAnswer(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    question = models.ForeignKey(GameQuestion, on_delete=models.CASCADE, related_name="answers")
    player = models.ForeignKey(GamePlayer, on_delete=models.CASCADE, related_name="answers")
    #: One of the option ids in the question's content.
    option_id = models.UUIDField()
    received_at = models.DateTimeField()
    #: Server time from the question start to receiving the answer.
    elapsed_ms = models.PositiveIntegerField()
    #: True/False for scored modes, null for opinion modes.
    is_correct = models.BooleanField(null=True)
    points = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            # The database, not a read-then-write check, guarantees one answer per player.
            models.UniqueConstraint(fields=["question", "player"], name="one_answer_per_player"),
        ]

    def __str__(self) -> str:
        return f"{self.player} → Q{self.question.number}"
