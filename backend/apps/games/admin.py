from django.contrib import admin

from apps.games.models import GamePlayer, GameQuestion, GameSession


class GamePlayerInline(admin.TabularInline):
    model = GamePlayer
    fields = ["display_name", "user", "score", "correct_count"]
    readonly_fields = fields
    extra = 0
    can_delete = False


class GameQuestionInline(admin.TabularInline):
    model = GameQuestion
    fields = ["number", "text", "started_at", "ends_at", "closed_at"]
    readonly_fields = fields
    extra = 0
    can_delete = False

    @admin.display(description="Question")
    def text(self, question: GameQuestion) -> str:
        return question.content.get("text", "")


@admin.register(GameSession)
class GameSessionAdmin(admin.ModelAdmin):
    """Read-only view of games for support and debugging; games change only by playing."""

    list_display = ["quiz_title", "kind", "mode", "state", "question_count", "started_at"]
    list_filter = ["kind", "mode", "state"]
    search_fields = ["id", "quiz__title", "players__user__username"]
    readonly_fields = [
        "kind",
        "mode",
        "state",
        "quiz",
        "quiz_info",
        "question_count",
        "current_number",
        "seq",
        "started_at",
        "finished_at",
    ]
    inlines = [GamePlayerInline, GameQuestionInline]

    @admin.display(description="Quiz")
    def quiz_title(self, session: GameSession) -> str:
        return session.quiz_info.get("title", "")

    def has_add_permission(self, request) -> bool:
        return False
