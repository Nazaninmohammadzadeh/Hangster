from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.accounts.avatars import AVATARS_BY_KEY, get_avatar
from apps.accounts.validators import clean_display_name, validate_username

User = get_user_model()


def as_drf_validation_error(error: DjangoValidationError) -> serializers.ValidationError:
    """Keep Django's validator codes (e.g. password_too_short) in API responses."""
    return serializers.ValidationError(
        [
            serializers.ErrorDetail(message, code=item.code)
            for item in error.error_list
            for message in item.messages
        ]
    )


def _validate_new_password(password: str, user) -> None:
    try:
        validate_password(password, user=user)
    except DjangoValidationError as error:
        raise as_drf_validation_error(error) from error


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
class AvatarSerializer(serializers.Serializer):
    key = serializers.CharField()
    emoji = serializers.CharField()
    color = serializers.CharField()


class MeSerializer(serializers.ModelSerializer):
    """The signed-in user's own account (includes private fields like email)."""

    display_name = serializers.CharField(source="profile.display_name")
    avatar = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "display_name", "avatar", "date_joined"]
        read_only_fields = fields

    def get_avatar(self, user) -> dict[str, str]:
        return get_avatar(user.profile.avatar).as_dict()


class SessionTokensSerializer(serializers.Serializer):
    access = serializers.CharField()
    access_expires_at = serializers.DateTimeField()
    # Seconds of validity: lets clients schedule refreshes with their own clock,
    # unaffected by device clock skew (standard OAuth `expires_in`).
    access_expires_in = serializers.SerializerMethodField()
    refresh = serializers.CharField()
    refresh_expires_at = serializers.DateTimeField()
    token_type = serializers.SerializerMethodField()

    def get_token_type(self, _tokens) -> str:
        return "Bearer"

    def get_access_expires_in(self, _tokens) -> int:
        return int(settings.JWT_ACCESS_TOKEN_LIFETIME.total_seconds())


# ---------------------------------------------------------------------------
# Input
# ---------------------------------------------------------------------------
class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    username = serializers.CharField(max_length=20, trim_whitespace=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    display_name = serializers.CharField(required=False, allow_blank=True, max_length=60)

    def validate_email(self, value: str) -> str:
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(
                "An account with this email already exists.", code="email_taken"
            )
        return value

    def validate_username(self, value: str) -> str:
        try:
            validate_username(value)
        except DjangoValidationError as error:
            raise as_drf_validation_error(error) from error
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("This username is taken.", code="username_taken")
        return value

    def validate_display_name(self, value: str) -> str | None:
        if not value.strip():
            return None  # optional: defaults to the username
        try:
            return clean_display_name(value)
        except DjangoValidationError as error:
            raise as_drf_validation_error(error) from error

    def validate(self, attrs):
        candidate = User(username=attrs.get("username", ""), email=attrs.get("email", ""))
        try:
            _validate_new_password(attrs.get("password", ""), candidate)
        except serializers.ValidationError as error:
            raise serializers.ValidationError({"password": error.detail}) from error
        return attrs


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254, trim_whitespace=True)
    password = serializers.CharField(trim_whitespace=False, max_length=128)


class RefreshSerializer(serializers.Serializer):
    refresh = serializers.CharField(max_length=128)


class ProfileUpdateSerializer(serializers.Serializer):
    # Trimming/blank checks happen in clean_display_name to return specific codes.
    display_name = serializers.CharField(
        required=False, allow_blank=True, trim_whitespace=False, max_length=60
    )
    avatar = serializers.CharField(required=False, max_length=32)

    def validate_display_name(self, value: str) -> str:
        try:
            return clean_display_name(value)
        except DjangoValidationError as error:
            raise as_drf_validation_error(error) from error

    def validate_avatar(self, value: str) -> str:
        if value not in AVATARS_BY_KEY:
            raise serializers.ValidationError(
                "Choose one of the available avatars.", code="invalid_avatar"
            )
        return value


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField(max_length=128)
    token = serializers.CharField(max_length=128)
    new_password = serializers.CharField(trim_whitespace=False, max_length=128)
