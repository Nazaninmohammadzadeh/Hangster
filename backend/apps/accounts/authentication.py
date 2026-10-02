from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from rest_framework import exceptions
from rest_framework.authentication import BaseAuthentication, get_authorization_header

from apps.accounts.tokens import TokenError, decode_access_token

UserModel = get_user_model()


class JWTAuthentication(BaseAuthentication):
    """`Authorization: Bearer <access token>`."""

    keyword = "bearer"

    def authenticate(self, request):
        header = get_authorization_header(request).split()
        if not header or header[0].lower() != self.keyword.encode():
            return None  # no credentials → other authenticators / NotAuthenticated
        if len(header) != 2:
            raise exceptions.AuthenticationFailed(
                "Invalid Authorization header.", code="token_invalid"
            )

        try:
            payload = decode_access_token(header[1].decode())
        except (TokenError, UnicodeDecodeError) as exc:
            code = getattr(exc, "code", "token_invalid")
            message = getattr(exc, "message", "Access token is invalid.")
            raise exceptions.AuthenticationFailed(message, code=code) from exc

        try:
            user = UserModel._default_manager.select_related("profile").get(pk=payload["sub"])
        except (UserModel.DoesNotExist, ValidationError, ValueError, KeyError) as exc:
            raise exceptions.AuthenticationFailed(
                "Access token is invalid.", code="token_invalid"
            ) from exc
        if not user.is_active:
            raise exceptions.AuthenticationFailed("This account is disabled.", code="user_inactive")
        return user, payload

    def authenticate_header(self, request) -> str:
        # Makes DRF answer 401 (not 403) when credentials are missing or invalid.
        return 'Bearer realm="api"'


class PublicEndpointAuthentication(BaseAuthentication):
    """
    For public endpoints (login, refresh, …): ignores any Authorization header,
    so a stale token never blocks signing in, while still letting DRF answer
    401 + WWW-Authenticate (instead of 403) when the endpoint rejects credentials.
    """

    def authenticate(self, request):
        return None

    def authenticate_header(self, request) -> str:
        return 'Bearer realm="api"'
