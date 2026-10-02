"""
Account and session business logic. Views only translate HTTP <-> these calls.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import update_last_login
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from apps.accounts.models import RefreshToken
from apps.accounts.tokens import (
    TokenError,
    create_access_token,
    generate_refresh_token,
    hash_token,
)

logger = logging.getLogger(__name__)
User = get_user_model()


@dataclass(frozen=True, slots=True)
class ClientInfo:
    """Where a session was created/used — shown later in 'active sessions'."""

    user_agent: str = ""
    ip_address: str | None = None


@dataclass(frozen=True, slots=True)
class SessionTokens:
    access: str
    access_expires_at: datetime
    refresh: str
    refresh_expires_at: datetime


class PasswordResetError(Exception):
    """The reset link is invalid, expired or already used."""


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------
@transaction.atomic
def register_user(
    *, email: str, username: str, password: str, display_name: str | None = None
) -> User:
    user = User.objects.create_user(
        username=username, email=User.objects.normalize_email(email), password=password
    )
    if display_name:
        update_profile(user, display_name=display_name)
    return user


def update_profile(user: User, *, display_name: str | None = None, avatar: str | None = None):
    profile = user.profile
    changed = []
    if display_name is not None:
        profile.display_name = display_name
        changed.append("display_name")
    if avatar is not None:
        profile.avatar = avatar
        changed.append("avatar")
    if changed:
        profile.save(update_fields=[*changed, "updated_at"])
    return profile


# ---------------------------------------------------------------------------
# Sessions (access + rotating refresh tokens)
# ---------------------------------------------------------------------------
def _issue(user: User, *, family_id: uuid.UUID, client: ClientInfo):
    raw_refresh = generate_refresh_token()
    record = RefreshToken.objects.create(
        user=user,
        family_id=family_id,
        token_hash=hash_token(raw_refresh),
        expires_at=timezone.now() + settings.JWT_REFRESH_TOKEN_LIFETIME,
        user_agent=client.user_agent[:256],
        ip_address=client.ip_address,
    )
    access, access_expires_at = create_access_token(user, session_id=family_id)
    tokens = SessionTokens(
        access=access,
        access_expires_at=access_expires_at,
        refresh=raw_refresh,
        refresh_expires_at=record.expires_at,
    )
    return tokens, record


def start_session(user: User, client: ClientInfo | None = None) -> SessionTokens:
    """Sign-in: a new token family (one per device/session)."""
    tokens, _record = _issue(user, family_id=uuid.uuid4(), client=client or ClientInfo())
    update_last_login(None, user)
    return tokens


def _revoke_family(family_id: uuid.UUID, reason: str) -> int:
    return RefreshToken.objects.filter(family_id=family_id, revoked_at__isnull=True).update(
        revoked_at=timezone.now(), revoked_reason=reason
    )


@transaction.atomic
def _rotate(raw_refresh: str, client: ClientInfo) -> tuple[User, SessionTokens] | TokenError:
    record = (
        RefreshToken.objects.select_for_update()
        .select_related("user")
        .filter(token_hash=hash_token(raw_refresh))
        .first()
    )
    if record is None:
        return TokenError("token_invalid", "Refresh token is invalid.")

    if record.revoked_at is not None:
        if record.revoked_reason == RefreshToken.RevokeReason.ROTATED:
            # A rotated token came back: someone else holds a copy. End the session.
            revoked = _revoke_family(record.family_id, RefreshToken.RevokeReason.REUSE_DETECTED)
            logger.warning(
                "Refresh token reuse detected for user %s; revoked %d token(s) in family %s",
                record.user_id,
                revoked,
                record.family_id,
            )
        return TokenError("token_revoked", "Refresh token has been revoked.")

    if record.expires_at <= timezone.now():
        return TokenError("token_expired", "Refresh token has expired.")

    if not record.user.is_active:
        _revoke_family(record.family_id, RefreshToken.RevokeReason.ADMIN)
        return TokenError("user_inactive", "This account is disabled.")

    tokens, new_record = _issue(record.user, family_id=record.family_id, client=client)
    record.revoked_at = timezone.now()
    record.revoked_reason = RefreshToken.RevokeReason.ROTATED
    record.replaced_by = new_record
    record.save(update_fields=["revoked_at", "revoked_reason", "replaced_by"])
    return record.user, tokens


def refresh_session(
    raw_refresh: str, client: ClientInfo | None = None
) -> tuple[User, SessionTokens]:
    # The transaction must commit (e.g. a reuse-detection revocation) before we raise.
    outcome = _rotate(raw_refresh, client or ClientInfo())
    if isinstance(outcome, TokenError):
        raise outcome
    return outcome


def end_session(raw_refresh: str) -> None:
    """Logout: revoke every token of this session. Unknown tokens are ignored."""
    record = RefreshToken.objects.filter(token_hash=hash_token(raw_refresh)).first()
    if record is not None:
        _revoke_family(record.family_id, RefreshToken.RevokeReason.LOGOUT)


def end_all_sessions(user: User, reason: str) -> int:
    return RefreshToken.objects.filter(user=user, revoked_at__isnull=True).update(
        revoked_at=timezone.now(), revoked_reason=reason
    )


# ---------------------------------------------------------------------------
# Password reset (link to the web app; email via the configured mailer)
# ---------------------------------------------------------------------------
def request_password_reset(email: str) -> None:
    """Send a reset link if an active account uses this email. Silent otherwise."""
    user = User.objects.filter(email__iexact=email.strip(), is_active=True).first()
    if user is None or not user.has_usable_password():
        return

    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    context = {
        "user": user,
        "display_name": user.profile.display_name,
        "reset_url": f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}",
        "valid_minutes": settings.PASSWORD_RESET_TIMEOUT // 60,
    }
    message = EmailMultiAlternatives(
        subject=render_to_string("accounts/email/password_reset_subject.txt", context).strip(),
        body=render_to_string("accounts/email/password_reset.txt", context),
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[user.email],
    )
    try:
        message.send()
    except Exception:
        # Answer exactly as for unknown emails: a 500 here would reveal that the
        # account exists. Operators see the failure in the logs.
        logger.exception("Password reset email could not be sent (user %s)", user.pk)


def _user_from_uid(uid: str):
    try:
        return User.objects.get(pk=force_str(urlsafe_base64_decode(uid)))
    except (TypeError, ValueError, OverflowError, ValidationError, User.DoesNotExist):
        return None  # malformed or unknown uid (e.g. not a UUID)


def check_password_reset_token(uid: str, token: str) -> User:
    user = _user_from_uid(uid)
    if user is None or not user.is_active or not default_token_generator.check_token(user, token):
        raise PasswordResetError
    return user


@transaction.atomic
def complete_password_reset(user: User, new_password: str) -> None:
    user.set_password(new_password)
    user.save(update_fields=["password"])
    # A reset usually means the old password leaked: sign out every device.
    end_all_sessions(user, RefreshToken.RevokeReason.PASSWORD_CHANGED)
