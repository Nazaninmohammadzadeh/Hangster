"""
Read-side queries for discovery. Visibility rules live here, in one place:

- discovery lists only PUBLISHED + PUBLIC quizzes in active categories;
- an UNLISTED quiz is reachable by its link (slug) but never listed;
- PRIVATE, DRAFT and ARCHIVED quizzes are visible to their author only
  (everyone else gets 404, so their existence is not revealed).
"""

from django.db.models import Count, Q, QuerySet, Sum
from django.db.models.functions import Coalesce

from apps.quizzes.models import Category, Quiz
from apps.quizzes.modes import MODE_RULES, SOCIAL_MODES

ORDERINGS: dict[str, tuple[str, ...]] = {
    # Deterministic for now (master plan §18); recency-weighted signals come later.
    "trending": ("-play_count", "-like_count", "-published_at", "title"),
    "popular": ("-like_count", "-play_count", "-published_at", "title"),
    "new": ("-published_at", "title"),
}
DEFAULT_ORDERING = "trending"
MAX_SEARCH_WORDS = 5
SECTION_SIZE = 10


def listed_quizzes() -> QuerySet[Quiz]:
    return Quiz.objects.filter(
        status=Quiz.Status.PUBLISHED,
        visibility=Quiz.Visibility.PUBLIC,
        category__is_active=True,
    ).select_related("category", "author__profile")


def search_quizzes(queryset: QuerySet[Quiz], text: str) -> QuerySet[Quiz]:
    """Every word must appear in the title, description or category name (any case)."""
    for word in text.split()[:MAX_SEARCH_WORDS]:
        queryset = queryset.filter(
            Q(title__icontains=word)
            | Q(description__icontains=word)
            | Q(category__name__icontains=word)
        )
    return queryset


def filter_quizzes(
    *,
    text: str = "",
    category: str = "",
    mode: str = "",
    language: str = "",
    live: bool = False,
    ordering: str = DEFAULT_ORDERING,
) -> QuerySet[Quiz]:
    queryset = listed_quizzes()
    if text:
        queryset = search_quizzes(queryset, text)
    if category:
        queryset = queryset.filter(category__slug=category)
    if mode:
        queryset = queryset.filter(game_mode=mode)
    if language:
        queryset = queryset.filter(language=language)
    if live:
        playable = [mode for mode, rules in MODE_RULES.items() if rules.live_playable]
        queryset = queryset.filter(game_mode__in=playable)
    return queryset.order_by(*ORDERINGS[ordering])


def categories_with_quizzes() -> QuerySet[Category]:
    """Active categories that have at least one listed quiz (no empty shelves)."""
    listed = Q(
        quizzes__status=Quiz.Status.PUBLISHED,
        quizzes__visibility=Quiz.Visibility.PUBLIC,
    )
    return (
        Category.objects.filter(is_active=True)
        .annotate(quiz_count=Count("quizzes", filter=listed))
        .filter(quiz_count__gt=0)
        .order_by("sort_order", "name")
    )


def discover_feed() -> dict[str, list]:
    listed = listed_quizzes()
    return {
        "featured": list(
            listed.filter(is_featured=True).order_by(*ORDERINGS["new"])[:SECTION_SIZE]
        ),
        "party": list(
            listed.filter(game_mode__in=SOCIAL_MODES).order_by(*ORDERINGS["trending"])[
                :SECTION_SIZE
            ]
        ),
        # Only quizzes people actually played: no plays yet means no trending shelf
        # (never fake engagement numbers).
        "trending": list(
            listed.filter(play_count__gt=0).order_by(*ORDERINGS["trending"])[:SECTION_SIZE]
        ),
        "new": list(listed.order_by(*ORDERINGS["new"])[:SECTION_SIZE]),
        "categories": list(categories_with_quizzes()),
    }


def get_visible_quiz(slug: str, user) -> Quiz | None:
    quiz = (
        Quiz.objects.select_related("category", "author__profile")
        .annotate(estimated_duration_seconds=Coalesce(Sum("questions__time_limit_seconds"), 0))
        .filter(slug=slug)
        .first()
    )
    if quiz is None:
        return None
    if quiz.status == Quiz.Status.PUBLISHED and quiz.visibility != Quiz.Visibility.PRIVATE:
        return quiz
    if user is not None and user.is_authenticated and quiz.author_id == user.pk:
        return quiz
    return None
