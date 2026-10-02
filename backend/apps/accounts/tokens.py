"""
Token primitives.

- Access tokens: short-lived JWTs (HS256, PyJWT) verified statelessly on every
  request; later also used to authenticate WebSocket connections.
- Refresh tokens: 384-bit random strings; only their SHA-256 hash is stored
  (see RefreshToken). They never contain user data.
"""

import hashlib
import secrets
import uuid
from datetime import datetime
from typing import Any

import jwt
from django.conf import settings
from django.utils import timezone

ACCESS_TOKEN_TYPE = "access"  # noqa: S105 (a claim value, not a secret)
CLOCK_SKEW_LEEWAY_SECONDS = 5


class TokenError(Exception):
    """A token was rejected. `code` is part of the public API (docs/api.md)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def create_access_token(user, *, session_id: uuid.UUID) -> tuple[str, datetime]:
    issued_at = timezone.now()
    expires_at = issued_at + settings.JWT_ACCESS_TOKEN_LIFETIME
    payload = {
        "iss": settings.JWT_ISSUER,
        "sub": str(user.pk),
        "typ": ACCESS_TOKEN_TYPE,
        "sid": str(session_id),
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": uuid.uuid4().hex,
    }
    token = jwt.encode(payload, settings.JWT_SIGNING_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expires_at


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SIGNING_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            issuer=settings.JWT_ISSUER,
            leeway=CLOCK_SKEW_LEEWAY_SECONDS,
            options={"require": ["exp", "iat", "iss", "sub", "typ"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("token_expired", "Access token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise TokenError("token_invalid", "Access token is invalid.") from exc
    if payload.get("typ") != ACCESS_TOKEN_TYPE:
        raise TokenError("token_invalid", "Access token is invalid.")
    return payload


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode()).hexdigest()
