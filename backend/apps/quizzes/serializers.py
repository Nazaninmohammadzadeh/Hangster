from rest_framework import serializers

from apps.accounts.avatars import get_avatar
from apps.quizzes.models import Category, Quiz
from apps.quizzes.modes import GameMode, rules_for
from apps.quizzes.selectors import ORDERINGS


def cover_of(quiz: Quiz) -> dict[str, str]:
    """The quiz's cover, falling back to its category's emoji and color."""
    return {
        "emoji": quiz.cover_emoji or quiz.category.emoji,
        "color": quiz.cover_color or quiz.category.color,
        "image_url": quiz.cover_image_url,
    }


class CategorySerializer(serializers.ModelSerializer):
    quiz_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Category
        fields = ["slug", "name", "emoji", "color", "description", "quiz_count"]


class CategoryRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["slug", "name", "emoji", "color"]


class QuizCardSerializer(serializers.ModelSerializer):
    """Compact representation for lists and discovery sections (no questions)."""

    category = CategoryRefSerializer()
    cover = serializers.SerializerMethodField()
    author = serializers.SerializerMethodField()

    class Meta:
        model = Quiz
        fields = [
            "id",
            "slug",
            "title",
            "game_mode",
            "language",
            "category",
            "cover",
            "question_count",
            "play_count",
            "is_official",
            "author",
        ]

    def get_cover(self, quiz: Quiz) -> dict[str, str]:
        return cover_of(quiz)

    def get_author(self, quiz: Quiz) -> dict[str, object] | None:
        if quiz.is_official or quiz.author is None:
            return None
        profile = quiz.author.profile
        return {
            "username": quiz.author.username,
            "display_name": profile.display_name,
            "avatar": get_avatar(profile.avatar).as_dict(),
        }


class QuizDetailSerializer(QuizCardSerializer):
    """Everything needed to decide to play. Questions are never exposed here."""

    estimated_duration_seconds = serializers.IntegerField(read_only=True, default=0)
    is_social = serializers.SerializerMethodField()
    is_solo_playable = serializers.SerializerMethodField()
    is_live_playable = serializers.SerializerMethodField()
    min_players = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta(QuizCardSerializer.Meta):
        fields = [
            *QuizCardSerializer.Meta.fields,
            "description",
            "like_count",
            "estimated_duration_seconds",
            "is_social",
            "is_solo_playable",
            "is_live_playable",
            "min_players",
            "status",
            "visibility",
            "is_owner",
            "published_at",
        ]

    def get_is_social(self, quiz: Quiz) -> bool:
        return rules_for(quiz.game_mode).social

    def get_is_solo_playable(self, quiz: Quiz) -> bool:
        return rules_for(quiz.game_mode).solo_playable

    def get_is_live_playable(self, quiz: Quiz) -> bool:
        return rules_for(quiz.game_mode).live_playable

    def get_min_players(self, quiz: Quiz) -> int:
        return rules_for(quiz.game_mode).min_players

    def get_is_owner(self, quiz: Quiz) -> bool:
        user = self.context.get("user")
        return bool(user and user.is_authenticated and quiz.author_id == user.pk)


class QuizFilterSerializer(serializers.Serializer):
    """Query parameters of GET /api/quizzes/."""

    q = serializers.CharField(required=False, allow_blank=True, max_length=100)
    category = serializers.SlugField(required=False, allow_blank=True, max_length=40)
    mode = serializers.ChoiceField(choices=GameMode.choices, required=False, allow_blank=True)
    language = serializers.CharField(required=False, allow_blank=True, max_length=10)
    #: Only quizzes that can be played in a live room already.
    live = serializers.BooleanField(required=False, default=False)
    ordering = serializers.ChoiceField(choices=list(ORDERINGS), required=False, default="trending")
