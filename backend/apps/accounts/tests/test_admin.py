import pytest

from apps.accounts import services
from apps.accounts.models import RefreshToken, User

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_client(client):
    admin = User.objects.create_superuser("boss", "boss@example.com", "a-strong-admin-pass")
    client.force_login(admin)
    return client


def test_admin_lists_users_with_profiles(admin_client, user):
    response = admin_client.get("/admin/accounts/user/")

    assert response.status_code == 200
    assert b"nazanin" in response.content
    assert b"Nazanin" in response.content


def test_admin_login_accepts_email(client):
    User.objects.create_superuser("boss", "boss@example.com", "a-strong-admin-pass")

    assert client.login(username="boss@example.com", password="a-strong-admin-pass")


def test_admin_can_revoke_sessions(admin_client, user):
    session = services.start_session(user)
    token = RefreshToken.objects.get(user=user)

    response = admin_client.post(
        "/admin/accounts/refreshtoken/",
        {"action": "revoke_sessions", "_selected_action": [str(token.pk)]},
    )

    assert response.status_code == 302
    token.refresh_from_db()
    assert token.revoked_reason == RefreshToken.RevokeReason.ADMIN
    assert session.refresh  # the raw token is never stored, only its hash
