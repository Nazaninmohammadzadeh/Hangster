from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.accounts import services
from apps.core.testing import throttle_rates
from apps.quizzes.models import Quiz
from apps.quizzes.modes import GameMode
from apps.quizzes.tests.factories import make_category, make_quiz

pytestmark = pytest.mark.django_db

CATEGORIES_URL = "/api/categories/"
DISCOVER_URL = "/api/discover/"
QUIZZES_URL = "/api/quizzes/"
CARD_FIELDS = {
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
}


def detail_url(slug: str) -> str:
    return f"/api/quizzes/{slug}/"


def slugs(items) -> list[str]:
    return [item["slug"] for item in items]


@pytest.fixture
def hidden_quizzes(user):
    """One quiz for every reason to stay out of listings; each would top every shelf otherwise."""
    tempting = {"mode": GameMode.WOULD_YOU_RATHER, "is_featured": True, "play_count": 100}
    return [
        make_quiz(slug="draft", status=Quiz.Status.DRAFT, **tempting),
        make_quiz(slug="archived", status=Quiz.Status.ARCHIVED, **tempting),
        make_quiz(slug="unlisted", visibility=Quiz.Visibility.UNLISTED, **tempting),
        make_quiz(slug="private", visibility=Quiz.Visibility.PRIVATE, author=user, **tempting),
        make_quiz(slug="inactive-category", category=make_category(is_active=False), **tempting),
    ]


# --- categories ------------------------------------------------------------


def test_categories_only_include_ones_with_listed_quizzes(api_client, hidden_quizzes):
    music = make_category("music", sort_order=2)
    movies = make_category("movies", sort_order=1)
    make_category("empty")
    make_quiz(category=music)
    make_quiz(category=music)
    make_quiz(category=movies)
    make_quiz(category=music, status=Quiz.Status.DRAFT)

    response = api_client.get(CATEGORIES_URL)

    assert response.status_code == 200
    body = response.json()
    assert [(item["slug"], item["quiz_count"]) for item in body] == [("movies", 1), ("music", 2)]
    assert set(body[0]) == {"slug", "name", "emoji", "color", "description", "quiz_count"}


# --- discover --------------------------------------------------------------


def test_discover_feed_sections(api_client, hidden_quizzes):
    now = timezone.now()
    party = make_category("party")
    classic = make_quiz(
        slug="classic", play_count=5, is_featured=True, published_at=now - timedelta(days=3)
    )
    make_quiz(
        slug="party-played",
        mode=GameMode.WOULD_YOU_RATHER,
        category=party,
        play_count=9,
        published_at=now - timedelta(days=2),
    )
    make_quiz(
        slug="party-new",
        mode=GameMode.THIS_OR_THAT,
        category=party,
        published_at=now - timedelta(days=1),
    )

    response = api_client.get(DISCOVER_URL)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"featured", "party", "trending", "new", "categories"}
    assert slugs(body["featured"]) == ["classic"]
    assert slugs(body["party"]) == ["party-played", "party-new"]
    # Only quizzes that were actually played can trend.
    assert slugs(body["trending"]) == ["party-played", "classic"]
    assert slugs(body["new"]) == ["party-new", "party-played", "classic"]
    assert sorted(slugs(body["categories"])) == sorted([classic.category.slug, "party"])
    assert set(body["featured"][0]) == CARD_FIELDS


def test_discover_feed_is_empty_without_content(api_client):
    response = api_client.get(DISCOVER_URL)

    assert response.json() == {
        "featured": [],
        "party": [],
        "trending": [],
        "new": [],
        "categories": [],
    }


def test_discover_query_count_does_not_grow_with_content(
    api_client, make_user, django_assert_num_queries
):
    author = make_user()
    for index in range(6):
        make_quiz(
            mode=GameMode.WOULD_YOU_RATHER,
            is_featured=True,
            play_count=index + 1,
            author=author if index % 2 else None,
        )

    with django_assert_num_queries(5):  # one per section
        response = api_client.get(DISCOVER_URL)

    assert len(response.json()["new"]) == 6


# --- list, search, filters ---------------------------------------------------


def test_list_shows_only_listed_quizzes(api_client, hidden_quizzes):
    make_quiz(slug="visible")

    response = api_client.get(QUIZZES_URL)

    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert slugs(body["results"]) == ["visible"]
    assert body["next"] is None
    assert body["previous"] is None


def test_quiz_cards(api_client, make_user):
    author = make_user(username="quizmaker", display_name="Quiz Maker")
    movies = make_category("movies", emoji="🎬", color="#AA0000")
    make_quiz(slug="official", category=movies, cover_emoji="🍿", cover_color="#00AA00")
    make_quiz(slug="community", category=movies, author=author)

    cards = {card["slug"]: card for card in api_client.get(QUIZZES_URL).json()["results"]}

    official = cards["official"]
    assert set(official) == CARD_FIELDS
    assert official["category"] == {
        "slug": "movies",
        "name": "Movies",
        "emoji": "🎬",
        "color": "#AA0000",
    }
    assert official["cover"] == {"emoji": "🍿", "color": "#00AA00", "image_url": ""}
    assert (official["is_official"], official["author"]) == (True, None)
    assert (official["question_count"], official["play_count"]) == (3, 0)

    community = cards["community"]
    # Without its own cover a quiz wears its category's emoji and color.
    assert community["cover"] == {"emoji": "🎬", "color": "#AA0000", "image_url": ""}
    assert community["is_official"] is False
    assert community["author"]["username"] == "quizmaker"
    assert community["author"]["display_name"] == "Quiz Maker"
    assert set(community["author"]["avatar"]) == {"key", "emoji", "color"}


def test_search_matches_every_word_in_title_description_or_category(api_client):
    movies = make_category("movies", name="Movies")
    make_quiz(slug="a", title="Space Movie Trivia", category=movies)
    make_quiz(slug="b", title="Ocean Life", description="Dive deep into SPACE-age submarines")
    make_quiz(slug="c", title="Space Facts", category=make_category("science", name="Science"))

    def search(text):
        response = api_client.get(QUIZZES_URL, {"q": text})
        return sorted(slugs(response.json()["results"]))

    assert search("space") == ["a", "b", "c"]
    assert search("SPACE movies") == ["a"]  # "movies" matches the category name
    assert search("  ocean   space ") == ["b"]
    assert search("nothing-like-this") == []


def test_filters_by_category_mode_and_language(api_client):
    party = make_category("party")
    make_quiz(slug="party-en", category=party, mode=GameMode.WOULD_YOU_RATHER)
    make_quiz(slug="party-tr", category=party, mode=GameMode.WOULD_YOU_RATHER, language="tr")
    make_quiz(slug="classic-en")

    def listed(**params):
        return sorted(slugs(api_client.get(QUIZZES_URL, params).json()["results"]))

    assert listed(category="party") == ["party-en", "party-tr"]
    assert listed(mode="classic_quiz") == ["classic-en"]
    assert listed(category="party", language="tr") == ["party-tr"]
    assert listed(category="no-such-category") == []


def test_filters_quizzes_that_can_be_played_live(api_client):
    make_quiz(slug="classic")
    make_quiz(slug="facts", mode=GameMode.TRUE_FALSE)
    make_quiz(slug="dilemmas", mode=GameMode.WOULD_YOU_RATHER)
    make_quiz(slug="party", mode=GameMode.MOST_LIKELY_TO)  # its live engine: Phase 8

    response = api_client.get(QUIZZES_URL, {"live": "true"})

    assert sorted(slugs(response.json()["results"])) == ["classic", "dilemmas", "facts"]


def test_orderings_are_deterministic(api_client):
    now = timezone.now()
    make_quiz(
        slug="old-hit",
        title="B",
        play_count=50,
        like_count=1,
        published_at=now - timedelta(days=30),
    )
    make_quiz(
        slug="loved", title="A", play_count=10, like_count=40, published_at=now - timedelta(days=20)
    )
    make_quiz(slug="fresh", title="C", published_at=now - timedelta(days=1))
    make_quiz(slug="fresh-twin", title="D", published_at=now - timedelta(days=1))

    def ordered(ordering=None):
        params = {"ordering": ordering} if ordering else {}
        return slugs(api_client.get(QUIZZES_URL, params).json()["results"])

    assert ordered("trending") == ["old-hit", "loved", "fresh", "fresh-twin"]
    assert ordered("popular") == ["loved", "old-hit", "fresh", "fresh-twin"]
    assert ordered("new") == ["fresh", "fresh-twin", "loved", "old-hit"]
    assert ordered() == ordered("trending")


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"mode": "battle_royale"}, "mode"),
        ({"ordering": "random"}, "ordering"),
        ({"q": "x" * 101}, "q"),
    ],
)
def test_invalid_filters_are_rejected(api_client, params, field):
    response = api_client.get(QUIZZES_URL, params)

    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert field in error["fields"]


def test_pagination(api_client):
    category = make_category()
    for _ in range(3):
        make_quiz(category=category)

    first = api_client.get(QUIZZES_URL, {"page_size": 2}).json()
    second = api_client.get(first["next"]).json()

    assert first["count"] == 3
    assert len(first["results"]) == 2
    assert second["next"] is None
    assert len(second["results"]) == 1
    assert not set(slugs(first["results"])) & set(slugs(second["results"]))

    missing = api_client.get(QUIZZES_URL, {"page": 9})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"


def test_list_query_count_does_not_grow_with_content(api_client, django_assert_num_queries):
    for _ in range(5):
        make_quiz()

    with django_assert_num_queries(2):  # count + page
        response = api_client.get(QUIZZES_URL)

    assert response.json()["count"] == 5


def test_search_is_rate_limited(api_client):
    with override_settings(**throttle_rates(catalog_search="2/min")):
        statuses = [api_client.get(QUIZZES_URL, {"q": "x"}).status_code for _ in range(3)]

    assert statuses == [200, 200, 429]


def test_public_endpoints_ignore_a_stale_token(api_client):
    make_quiz(slug="visible")
    api_client.credentials(HTTP_AUTHORIZATION="Bearer expired-or-garbage")

    assert api_client.get(QUIZZES_URL).status_code == 200
    assert api_client.get(DISCOVER_URL).status_code == 200
    assert api_client.get(CATEGORIES_URL).status_code == 200


# --- detail ----------------------------------------------------------------


def test_quiz_detail(api_client):
    make_quiz(slug="world-capitals", description="Capitals!", questions=4)

    response = api_client.get(detail_url("world-capitals"))

    assert response.status_code == 200
    body = response.json()
    assert set(body) == CARD_FIELDS | {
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
    }
    assert body["description"] == "Capitals!"
    assert body["question_count"] == 4
    assert body["estimated_duration_seconds"] == 4 * 20
    assert (body["is_social"], body["is_solo_playable"], body["min_players"]) == (False, True, 1)
    assert body["is_live_playable"] is True
    assert (body["status"], body["visibility"], body["is_owner"]) == ("published", "public", False)
    # Questions and answers are never part of the public quiz page.
    assert b"Option 1" not in response.content
    assert b"is_correct" not in response.content


def test_party_game_detail_says_it_needs_a_group(api_client):
    make_quiz(slug="mlt", mode=GameMode.MOST_LIKELY_TO)

    body = api_client.get(detail_url("mlt")).json()

    assert (body["is_social"], body["is_solo_playable"], body["min_players"]) == (True, False, 3)
    assert body["is_live_playable"] is False  # its live engine arrives in its own phase


def test_unlisted_quiz_opens_by_link(api_client):
    make_quiz(slug="secret-party", visibility=Quiz.Visibility.UNLISTED)

    response = api_client.get(detail_url("secret-party"))

    assert response.status_code == 200
    assert response.json()["visibility"] == "unlisted"


@pytest.fixture
def own_hidden_quizzes(user):
    return [
        make_quiz(slug="my-draft", author=user, status=Quiz.Status.DRAFT, questions=0),
        make_quiz(slug="my-private", author=user, visibility=Quiz.Visibility.PRIVATE),
        make_quiz(slug="my-archived", author=user, status=Quiz.Status.ARCHIVED),
    ]


@pytest.mark.parametrize("slug", ["my-draft", "my-private", "my-archived"])
def test_author_can_open_their_hidden_quiz(auth_client, own_hidden_quizzes, slug):
    response = auth_client.get(detail_url(slug))

    assert response.status_code == 200
    assert response.json()["is_owner"] is True


def test_empty_draft_has_zero_duration(auth_client, own_hidden_quizzes):
    assert auth_client.get(detail_url("my-draft")).json()["estimated_duration_seconds"] == 0


@pytest.mark.parametrize("slug", ["my-draft", "my-private", "my-archived", "no-such-quiz"])
def test_hidden_or_missing_quiz_is_not_found_for_anyone_else(
    api_client, make_user, own_hidden_quizzes, slug
):
    assert api_client.get(detail_url(slug)).status_code == 404

    stranger = services.start_session(make_user())
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {stranger.access}")
    response = api_client.get(detail_url(slug))

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Not found."}}


def test_detail_is_a_single_query(api_client, django_assert_num_queries):
    make_quiz(slug="one-query")

    with django_assert_num_queries(1):
        api_client.get(detail_url("one-query"))
