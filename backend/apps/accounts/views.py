from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import exceptions, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts import services
from apps.accounts.authentication import PublicEndpointAuthentication
from apps.accounts.avatars import AVATARS
from apps.accounts.serializers import (
    AvatarSerializer,
    LoginSerializer,
    MeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileUpdateSerializer,
    RefreshSerializer,
    RegisterSerializer,
    SessionTokensSerializer,
    as_drf_validation_error,
)
from apps.accounts.throttling import (
    LoginThrottle,
    PasswordResetThrottle,
    RefreshThrottle,
    RegisterThrottle,
)
from apps.accounts.tokens import TokenError

INVALID_CREDENTIALS = "Incorrect email/username or password."


def _client_info(request) -> services.ClientInfo:
    return services.ClientInfo(
        user_agent=request.headers.get("User-Agent", ""),
        ip_address=request.META.get("REMOTE_ADDR"),
    )


def _session_response(user, tokens: services.SessionTokens, *, status_code=status.HTTP_200_OK):
    return Response(
        {"user": MeSerializer(user).data, "tokens": SessionTokensSerializer(tokens).data},
        status=status_code,
    )


class RegisterView(APIView):
    """Create an account and sign it in (returns the same body as login)."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [RegisterThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = services.register_user(**serializer.validated_data)
        tokens = services.start_session(user, _client_info(request))
        return _session_response(user, tokens, status_code=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [LoginThrottle]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data["identifier"],
            password=serializer.validated_data["password"],
        )
        if user is None:
            # Same answer for unknown accounts, wrong passwords and disabled users.
            raise exceptions.AuthenticationFailed(INVALID_CREDENTIALS, code="invalid_credentials")
        tokens = services.start_session(user, _client_info(request))
        return _session_response(user, tokens)


class RefreshView(APIView):
    """Exchange a refresh token for a new access + refresh pair (rotation)."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [RefreshThrottle]

    def post(self, request):
        serializer = RefreshSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            _user, tokens = services.refresh_session(
                serializer.validated_data["refresh"], _client_info(request)
            )
        except TokenError as error:
            raise exceptions.AuthenticationFailed(error.message, code=error.code) from error
        return Response({"tokens": SessionTokensSerializer(tokens).data})


class LogoutView(APIView):
    """Revoke the session's refresh tokens. Works even if the access token expired."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [RefreshThrottle]

    def post(self, request):
        serializer = RefreshSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.end_session(serializer.validated_data["refresh"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    def get(self, request):
        return Response(MeSerializer(request.user).data)

    def patch(self, request):
        serializer = ProfileUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        services.update_profile(request.user, **serializer.validated_data)
        return Response(MeSerializer(request.user).data)


class AvatarListView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]

    def get(self, request):
        return Response(AvatarSerializer([avatar.as_dict() for avatar in AVATARS], many=True).data)


class PasswordResetRequestView(APIView):
    """Always 202 so the response never reveals whether an account exists."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.request_password_reset(serializer.validated_data["email"])
        return Response(
            {"detail": "If an account uses this email, a reset link is on its way."},
            status=status.HTTP_202_ACCEPTED,
        )


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            user = services.check_password_reset_token(data["uid"], data["token"])
        except services.PasswordResetError as error:
            raise exceptions.ValidationError(
                "This reset link is invalid or has expired.", code="invalid_token"
            ) from error
        try:
            validate_password(data["new_password"], user=user)
        except DjangoValidationError as error:
            raise exceptions.ValidationError(
                {"new_password": as_drf_validation_error(error).detail}
            ) from error
        services.complete_password_reset(user, data["new_password"])
        return Response(status=status.HTTP_204_NO_CONTENT)
