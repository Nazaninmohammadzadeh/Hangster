"""Access tokens, refresh rotation, reuse detection and logout."""

from datetime import timedelta

import jwt
import pytest
from django.conf import settings
from django.test import override_settings
from django.utils import timezone

from apps.accounts import services
from apps.accounts.models import RefreshToken
from apps.accounts.tokens import hash_token

pytestmark = pytest.mark.django_db

REFRESH_URL = "/api/auth/refresh/"
LOGOUT_URL = "/api/auth/logout/"
ME_URL = "/api/profiles/me/"


def refresh(client, token):
    return client.post(REFRESH_URL, {"refresh": token}, format="json")


def error_code(response):
    return response.json()["error"]["code"]


# --- Refresh rotation ---------------------------------------------------------
def test_refresh_returns_a_new_pair_and_retires_the_old_token(api_client, session):
    response = refresh(api_client, session.refresh)

    assert response.status_code == 200
    tokens = response.json()["tokens"]
    assert tokens["refresh"] != session.refresh
    assert tokens["access"] != session.access

    old = RefreshToken.objects.get(token_hash=hash_token(session.refresh))
    new = RefreshToken.objects.get(token_hash=hash_token(tokens["refresh"]))
    assert old.revoked_reason == RefreshToken.RevokeReason.ROTATED
    assert old.replaced_by == new
    assert new.family_id == old.family_id
    assert new.is_active


def test_refreshed_access_token_works(api_client, session):
    access = refresh(api_client, session.refresh).json()["tokens"]["access"]
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    assert api_client.get(ME_URL).status_code == 200


def test_reusing_a_rotated_refresh_token_revokes_the_whole_session(api_client, session):
    second = refresh(api_client, session.refresh).json()["tokens"]["refresh"]

    replay = refresh(api_client, session.refresh)  # attacker replays the stolen old token

    assert replay.status_code == 401
    assert error_code(replay) == "token_revoked"
    # The legitimate device's current token is now dead too.
    after = refresh(api_client, second)
    assert after.status_code == 401
    assert error_code(after) == "token_revoked"
    reasons = set(RefreshToken.objects.values_list("revoked_reason", flat=True))
    assert RefreshToken.RevokeReason.REUSE_DETECTED in reasons


def test_reuse_detection_only_affects_the_compromised_session(api_client, user):
    phone = services.start_session(user)
    laptop = services.start_session(user)
    refresh(api_client, phone.refresh)
    refresh(api_client, phone.refresh)  # replay → phone session revoked

    assert refresh(api_client, laptop.refresh).status_code == 200


def test_expired_refresh_token_is_rejected(api_client, session):
    RefreshToken.objects.filter(token_hash=hash_token(session.refresh)).update(
        expires_at=timezone.now() - timedelta(seconds=1)
    )

    response = refresh(api_client, session.refresh)

    assert response.status_code == 401
    assert error_code(response) == "token_expired"


def test_unknown_refresh_token_is_rejected(api_client):
    response = refresh(api_client, "definitely-not-a-token")

    assert response.status_code == 401
    assert error_code(response) == "token_invalid"


def test_refresh_for_disabled_user_is_rejected(api_client, user, session):
    user.is_active = False
    user.save()

    response = refresh(api_client, session.refresh)

    assert error_code(response) == "user_inactive"


def test_refresh_tokens_are_stored_hashed(session):
    assert not RefreshToken.objects.filter(token_hash=session.refresh).exists()
    assert RefreshToken.objects.filter(token_hash=hash_token(session.refresh)).exists()


# --- Logout -----------------------------------------------------------------------
def test_logout_revokes_the_session(api_client, session):
    response = api_client.post(LOGOUT_URL, {"refresh": session.refresh}, format="json")

    assert response.status_code == 204
    assert error_code(refresh(api_client, session.refresh)) == "token_revoked"


def test_logout_with_unknown_token_is_harmless(api_client):
    response = api_client.post(LOGOUT_URL, {"refresh": "unknown"}, format="json")

    assert response.status_code == 204


def test_logout_keeps_other_devices_signed_in(api_client, user):
    phone = services.start_session(user)
    laptop = services.start_session(user)

    api_client.post(LOGOUT_URL, {"refresh": phone.refresh}, format="json")

    assert refresh(api_client, laptop.refresh).status_code == 200


# --- Access tokens ----------------------------------------------------------------
def test_missing_credentials_get_401_with_bearer_challenge(api_client):
    response = api_client.get(ME_URL)

    assert response.status_code == 401
    assert error_code(response) == "not_authenticated"
    assert response["WWW-Authenticate"].startswith("Bearer")


@override_settings(JWT_ACCESS_TOKEN_LIFETIME=timedelta(seconds=-60))
def test_expired_access_token_is_rejected_with_token_expired(api_client, user):
    expired = services.start_session(user).access
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {expired}")

    response = api_client.get(ME_URL)

    assert response.status_code == 401
    assert error_code(response) == "token_expired"


def test_tampered_access_token_is_rejected(api_client, session):
    header, payload, signature = session.access.split(".")
    forged = f"{header}.{payload}.{signature[:-2]}{'AA' if signature[-2:] != 'AA' else 'BB'}"
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {forged}")

    assert error_code(api_client.get(ME_URL)) == "token_invalid"


def test_token_signed_with_another_key_is_rejected(api_client, user):
    claims = jwt.decode(services.start_session(user).access, options={"verify_signature": False})
    forged = jwt.encode(claims, "attacker-key-" + "x" * 32, algorithm="HS256")
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {forged}")

    assert error_code(api_client.get(ME_URL)) == "token_invalid"


def test_unsigned_alg_none_token_is_rejected(api_client, user):
    claims = jwt.decode(services.start_session(user).access, options={"verify_signature": False})
    unsigned = jwt.encode(claims, key=None, algorithm="none")
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {unsigned}")

    assert error_code(api_client.get(ME_URL)) == "token_invalid"


def test_refresh_token_cannot_be_used_as_access_token(api_client, session):
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {session.refresh}")

    assert error_code(api_client.get(ME_URL)) == "token_invalid"


def test_access_token_of_disabled_user_is_rejected(api_client, user, session):
    user.is_active = False
    user.save()
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")

    assert error_code(api_client.get(ME_URL)) == "user_inactive"


def test_access_token_claims(session, user):
    claims = jwt.decode(
        session.access,
        settings.JWT_SIGNING_KEY,
        algorithms=["HS256"],
        issuer=settings.JWT_ISSUER,
    )

    assert claims["sub"] == str(user.pk)
    assert claims["typ"] == "access"
    assert claims["exp"] - claims["iat"] == int(settings.JWT_ACCESS_TOKEN_LIFETIME.total_seconds())
