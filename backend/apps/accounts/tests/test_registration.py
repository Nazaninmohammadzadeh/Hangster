import pytest

from apps.accounts.avatars import AVATARS_BY_KEY
from apps.accounts.models import Profile, User
from apps.accounts.tests import DEFAULT_PASSWORD

pytestmark = pytest.mark.django_db

URL = "/api/auth/register/"


def register(client, **overrides):
    data = {"email": "ali@example.com", "username": "ali_k", "password": DEFAULT_PASSWORD}
    data.update(overrides)
    return client.post(URL, data, format="json")


def field_codes(response, field):
    return [error["code"] for error in response.json()["error"]["fields"][field]]


def test_register_creates_account_profile_and_session(api_client):
    response = register(api_client, display_name="  Ali   K  ")

    assert response.status_code == 201
    body = response.json()
    assert body["user"]["username"] == "ali_k"
    assert body["user"]["email"] == "ali@example.com"
    assert body["user"]["display_name"] == "Ali K"
    assert body["user"]["avatar"]["key"] in AVATARS_BY_KEY
    assert body["tokens"]["token_type"] == "Bearer"
    assert body["tokens"]["access_expires_in"] == 15 * 60
    assert body["tokens"]["access"] and body["tokens"]["refresh"]
    assert "password" not in body["user"]

    user = User.objects.get(username="ali_k")
    assert user.check_password(DEFAULT_PASSWORD)
    assert user.password.startswith("md5$")  # hashed (tests use the fast hasher)
    assert Profile.objects.filter(user=user).exists()


def test_display_name_defaults_to_username(api_client):
    response = register(api_client)

    assert response.json()["user"]["display_name"] == "ali_k"


def test_email_domain_is_normalised(api_client):
    response = register(api_client, email="Ali@Example.COM")

    assert response.json()["user"]["email"] == "Ali@example.com"


def test_duplicate_email_is_rejected_case_insensitively(api_client, make_user):
    make_user(email="ali@example.com")

    response = register(api_client, email="ALI@example.com", username="someone_else")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "validation_error"
    assert field_codes(response, "email") == ["email_taken"]


def test_duplicate_username_is_rejected_case_insensitively(api_client, make_user):
    make_user(username="Ali_K")

    response = register(api_client, username="ali_k")

    assert response.status_code == 400
    assert field_codes(response, "username") == ["username_taken"]


@pytest.mark.parametrize("username", ["ab", "has space", "émile", "x" * 21, "dot.ted", "dash-ed"])
def test_invalid_usernames_are_rejected(api_client, username):
    response = register(api_client, username=username)

    assert response.status_code == 400
    assert "invalid_username" in field_codes(response, "username") or "max_length" in field_codes(
        response, "username"
    )


@pytest.mark.parametrize("username", ["admin", "Hangster", "SUPPORT"])
def test_reserved_usernames_are_rejected(api_client, username):
    response = register(api_client, username=username)

    assert field_codes(response, "username") == ["username_reserved"]


@pytest.mark.parametrize(
    ("password", "expected_code"),
    [
        ("short1!", "password_too_short"),
        ("password", "password_too_common"),
        ("4815162342", "password_entirely_numeric"),
    ],
)
def test_weak_passwords_are_rejected_with_specific_codes(api_client, password, expected_code):
    response = register(api_client, password=password)

    assert response.status_code == 400
    assert expected_code in field_codes(response, "password")


def test_password_similar_to_username_is_rejected(api_client):
    response = register(api_client, username="sunflower_42", password="sunflower_42")

    assert "password_too_similar" in field_codes(response, "password")


def test_too_long_display_name_is_rejected(api_client):
    response = register(api_client, display_name="x" * 31)

    assert field_codes(response, "display_name") == ["display_name_too_long"]


def test_missing_fields_are_reported_per_field(api_client):
    response = api_client.post(URL, {}, format="json")

    fields = response.json()["error"]["fields"]
    assert {"email", "username", "password"} <= set(fields)
    assert fields["email"][0]["code"] == "required"
