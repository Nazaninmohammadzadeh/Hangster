import pytest

from apps.accounts.tests import DEFAULT_PASSWORD

pytestmark = pytest.mark.django_db

URL = "/api/auth/login/"


def login(client, identifier, password=DEFAULT_PASSWORD):
    return client.post(URL, {"identifier": identifier, "password": password}, format="json")


@pytest.mark.parametrize(
    "identifier", ["nazanin@example.com", "NAZANIN@EXAMPLE.COM", "nazanin", "NaZaNiN"]
)
def test_login_with_email_or_username_case_insensitively(api_client, user, identifier):
    response = login(api_client, identifier)

    assert response.status_code == 200
    body = response.json()
    assert body["user"]["username"] == "nazanin"
    assert body["user"]["display_name"] == "Nazanin"
    assert body["tokens"]["access"] and body["tokens"]["refresh"]


def test_login_records_last_login(api_client, user):
    assert user.last_login is None

    login(api_client, "nazanin")

    user.refresh_from_db()
    assert user.last_login is not None


def test_access_token_from_login_authenticates_requests(api_client, user):
    access = login(api_client, "nazanin").json()["tokens"]["access"]
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    response = api_client.get("/api/profiles/me/")

    assert response.status_code == 200
    assert response.json()["username"] == "nazanin"


@pytest.mark.parametrize(
    ("identifier", "password"),
    [
        ("nazanin", "wrong-password-123"),
        ("nobody", DEFAULT_PASSWORD),
        ("nobody@example.com", DEFAULT_PASSWORD),
    ],
)
def test_wrong_credentials_get_one_generic_error(api_client, user, identifier, password):
    response = login(api_client, identifier, password)

    assert response.status_code == 401
    assert response.json() == {
        "error": {
            "code": "invalid_credentials",
            "message": "Incorrect email/username or password.",
        }
    }


def test_disabled_account_cannot_log_in(api_client, user):
    user.is_active = False
    user.save()

    response = login(api_client, "nazanin")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_credentials"


def test_login_requires_both_fields(api_client):
    response = api_client.post(URL, {"identifier": ""}, format="json")

    assert response.status_code == 400
    assert {"identifier", "password"} <= set(response.json()["error"]["fields"])


def test_login_ignores_a_stale_authorization_header(api_client, user):
    api_client.credentials(HTTP_AUTHORIZATION="Bearer not-a-real-token")

    response = login(api_client, "nazanin")

    assert response.status_code == 200
