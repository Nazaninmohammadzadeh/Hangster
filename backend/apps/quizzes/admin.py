from django.contrib import admin, messages
from django.db import transaction

from apps.quizzes.models import Category, Option, Question, Quiz
from apps.quizzes.services import (
    QuizValidationError,
    announce_removed,
    archive_quizzes,
    publish_quiz,
)


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ["emoji", "name", "slug", "sort_order", "is_active"]
    list_editable = ["sort_order", "is_active"]
    list_display_links = ["name"]
    search_fields = ["name", "slug"]
    prepopulated_fields = {"slug": ["name"]}


class QuestionInline(admin.TabularInline):
    model = Question
    fields = ["order", "type", "text", "time_limit_seconds", "points"]
    extra = 0
    show_change_link = True


@admin.register(Quiz)
class QuizAdmin(admin.ModelAdmin):
    list_display = [
        "title",
        "game_mode",
        "category",
        "status",
        "visibility",
        "is_official",
        "is_featured",
        "question_count",
        "play_count",
        "published_at",
    ]
    list_filter = ["status", "visibility", "game_mode", "category", "is_official", "is_featured"]
    search_fields = ["title", "slug", "description", "author__username"]
    list_select_related = ["category", "author"]
    readonly_fields = ["question_count", "play_count", "like_count", "published_at"]
    raw_id_fields = ["author"]
    inlines = [QuestionInline]
    actions = ["validate_and_publish", "archive"]

    @admin.action(description="Validate and publish")
    def validate_and_publish(self, request, queryset):
        for quiz in queryset:
            try:
                publish_quiz(quiz)
            except QuizValidationError as error:
                self.message_user(request, f"{quiz}: {error}", messages.ERROR)
            else:
                self.message_user(request, f"Published {quiz}.", messages.SUCCESS)

    @admin.action(description="Archive (hide everywhere)")
    def archive(self, request, queryset):
        count = archive_quizzes(queryset.values_list("pk", flat=True))
        self.message_user(
            request,
            f"Archived {count} quiz(zes); their unfinished games were ended.",
            messages.SUCCESS,
        )

    @transaction.atomic
    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        # Taken back from published by editing the status field: same effect as archiving.
        if change and "status" in form.changed_data and obj.status != Quiz.Status.PUBLISHED:
            announce_removed([obj.pk])


class OptionInline(admin.TabularInline):
    model = Option
    fields = ["order", "text", "is_correct"]
    extra = 0


@admin.register(Question)
class QuestionAdmin(admin.ModelAdmin):
    list_display = ["text", "quiz", "type", "order"]
    list_filter = ["type", "quiz__game_mode"]
    search_fields = ["text", "quiz__title"]
    list_select_related = ["quiz"]
    inlines = [OptionInline]
