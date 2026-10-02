import uuid

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models

from apps.core.models import TimeStampedModel
from apps.quizzes.modes import (
    MAX_POINTS,
    MAX_TIME_LIMIT_SECONDS,
    MIN_TIME_LIMIT_SECONDS,
    GameMode,
    QuestionType,
)

hex_color = RegexValidator(r"^#[0-9A-Fa-f]{6}$", "Use a #RRGGBB color.")


class Category(TimeStampedModel):
    """Browsable theme (Movies, Couples, Party…). Names are English; clients translate by slug."""

    slug = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=60)
    emoji = models.CharField(max_length=8)
    color = models.CharField(max_length=7, validators=[hex_color])
    description = models.CharField(max_length=200, blank=True)
    sort_order = models.PositiveSmallIntegerField(default=100)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name_plural = "categories"

    def __str__(self) -> str:
        return f"{self.emoji} {self.name}"


class Quiz(TimeStampedModel):
    class Visibility(models.TextChoices):
        PUBLIC = "public", "Public (listed in discovery)"
        UNLISTED = "unlisted", "Unlisted (anyone with the link)"
        PRIVATE = "private", "Private (only the author)"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        ARCHIVED = "archived", "Archived"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    #: Shareable identifier: /quiz/<slug>.
    slug = models.SlugField(max_length=90, unique=True)
    #: Null for official Hangster content. A user's quizzes go when the account goes.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="quizzes",
    )
    is_official = models.BooleanField(default=False)
    title = models.CharField(max_length=100)
    description = models.CharField(max_length=500, blank=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="quizzes")
    #: Language of the content (BCP 47, e.g. "en", "tr").
    language = models.CharField(max_length=10, default="en")
    game_mode = models.CharField(max_length=32, choices=GameMode.choices)
    visibility = models.CharField(
        max_length=16, choices=Visibility.choices, default=Visibility.PRIVATE
    )
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    #: Covers need no uploads yet: an emoji on a color. Images come with object storage.
    cover_emoji = models.CharField(max_length=8, blank=True)
    cover_color = models.CharField(max_length=7, blank=True, validators=[hex_color])
    cover_image_url = models.URLField(blank=True)
    is_featured = models.BooleanField(default=False)
    #: Denormalised counters (kept current by services; never edited by clients).
    question_count = models.PositiveSmallIntegerField(default=0)
    play_count = models.PositiveIntegerField(default=0)
    like_count = models.PositiveIntegerField(default=0)
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-published_at", "title"]
        verbose_name_plural = "quizzes"
        indexes = [
            models.Index(fields=["status", "visibility", "-published_at"], name="quiz_listing_idx"),
            models.Index(fields=["category", "status", "visibility"], name="quiz_category_idx"),
        ]

    def __str__(self) -> str:
        return self.title


class Question(TimeStampedModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    quiz = models.ForeignKey(Quiz, on_delete=models.CASCADE, related_name="questions")
    type = models.CharField(max_length=32, choices=QuestionType.choices)
    text = models.CharField(max_length=300)
    image_url = models.URLField(blank=True)
    #: Shown after the answer is revealed (classic quizzes).
    explanation = models.CharField(max_length=500, blank=True)
    time_limit_seconds = models.PositiveSmallIntegerField(
        default=20,
        validators=[
            MinValueValidator(MIN_TIME_LIMIT_SECONDS),
            MaxValueValidator(MAX_TIME_LIMIT_SECONDS),
        ],
    )
    points = models.PositiveSmallIntegerField(
        default=1000, validators=[MaxValueValidator(MAX_POINTS)]
    )
    order = models.PositiveSmallIntegerField()
    #: Mode/type-specific extras that don't need to be searchable.
    config = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["order"]
        constraints = [
            models.UniqueConstraint(fields=["quiz", "order"], name="question_order_unique"),
        ]

    def __str__(self) -> str:
        return self.text


class Option(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    question = models.ForeignKey(Question, on_delete=models.CASCADE, related_name="options")
    text = models.CharField(max_length=120)
    image_url = models.URLField(blank=True)
    order = models.PositiveSmallIntegerField()
    #: True/False for scored questions; null for opinion/personal questions.
    is_correct = models.BooleanField(null=True, blank=True)

    class Meta:
        ordering = ["order"]
        constraints = [
            models.UniqueConstraint(fields=["question", "order"], name="option_order_unique"),
        ]

    def __str__(self) -> str:
        return self.text
