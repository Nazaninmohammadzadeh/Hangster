import pytest

from apps.accounts.avatars import AVATARS
from apps.accounts.models import Profile, User

pytestmark = pytest.mark.django_db

ME_URL = "/api/profiles/me/"


def test_me_returns_account_and_profile(auth_client, user):
    response = auth_client.get(ME_URL)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"id", "username", "email", "display_name", "avatar", "date_joined"}
    assert body["id"] == str(user.pk)
    assert body["display_name"] == "Nazanin"
    assert set(body["avatar"]) == {"key", "emoji", "color"}
    assert body["date_joined"].endswith("Z")


def test_me_requires_authentication(api_client):
    assert api_client.get(ME_URL).status_code == 401


def test_update_display_name_and_avatar(auth_client, user):
    response = auth_client.patch(ME_URL, {"display_name": " Naz  ", "avatar": "owl"}, format="json")

    assert response.status_code == 200
    assert response.json()["display_name"] == "Naz"
    assert response.json()["avatar"] == {"key": "owl", "emoji": "🦉", "color": "#78716C"}
    profile = Profile.objects.get(user=user)
    assert (profile.display_name, profile.avatar) == ("Naz", "owl")


def test_partial_update_keeps_other_fields(auth_client, user):
    auth_client.patch(ME_URL, {"avatar": "robot"}, format="json")

    assert auth_client.get(ME_URL).json()["display_name"] == "Nazanin"


def test_username_and_email_are_not_editable_here(auth_client, user):
    auth_client.patch(ME_URL, {"username": "hacker", "email": "x@example.com"}, format="json")

    user.refresh_from_db()
    assert (user.username, user.email) == ("nazanin", "nazanin@example.com")


@pytest.mark.parametrize(
    ("payload", "field", "code"),
    [
        ({"avatar": "dragon"}, "avatar", "invalid_avatar"),
        ({"display_name": "   "}, "display_name", "display_name_blank"),
        ({"display_name": "y" * 31}, "display_name", "display_name_too_long"),
    ],
)
def test_invalid_profile_updates(auth_client, payload, field, code):
    response = auth_client.patch(ME_URL, payload, format="json")

    assert response.status_code == 400
    assert response.json()["error"]["fields"][field][0]["code"] == code


def test_avatars_list_is_public(api_client):
    response = api_client.get("/api/profiles/avatars/")

    assert response.status_code == 200
    assert [item["key"] for item in response.json()] == [avatar.key for avatar in AVATARS]


def test_superuser_created_outside_the_api_gets_a_profile(db):
    admin = User.objects.create_superuser("boss", "boss@example.com", "a-strong-admin-pass")

    assert admin.profile.display_name == "boss"
