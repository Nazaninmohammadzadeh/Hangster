import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone

from apps.accounts.avatars import AVATAR_CHOICES, DEFAULT_AVATAR
from apps.accounts.validators import DISPLAY_NAME_MAX_LENGTH
from apps.core.models import TimeStampedModel


class User(AbstractUser):
    """
    Project user model, defined before the first migration on purpose: Django
    cannot cleanly swap AUTH_USER_MODEL once tables exist.

    UUID primary keys keep user ids non-enumerable in public APIs. Email and
    username are unique case-insensitively; people sign in with either.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField("email address")

    class Meta(AbstractUser.Meta):
        constraints = [
            models.UniqueConstraint(
                Lower("email"),
                name="accounts_user_email_ci_unique",
                condition=~models.Q(email=""),
            ),
            models.UniqueConstraint(Lower("username"), name="accounts_user_username_ci_unique"),
        ]


class Profile(TimeStampedModel):
    """Public-facing identity: what other players see in rooms and leaderboards."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        primary_key=True,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    display_name = models.CharField(max_length=DISPLAY_NAME_MAX_LENGTH)
    avatar = models.CharField(max_length=32, choices=AVATAR_CHOICES, default=DEFAULT_AVATAR)

    def __str__(self) -> str:
        return f"{self.display_name} (@{self.user.username})"


class RefreshToken(models.Model):
    """
    A long-lived, single-use refresh token. Only its SHA-256 hash is stored.

    Every refresh rotates the token: the used row is revoked with reason
    `rotated` and points at its replacement. All tokens descending from one
    sign-in share a `family_id` (one session on one device). Presenting an
    already-rotated token means it was copied, so the whole family is revoked.
    """

    class RevokeReason(models.TextChoices):
        ROTATED = "rotated", "Rotated"
        LOGOUT = "logout", "Logged out"
        REUSE_DETECTED = "reuse_detected", "Reuse detected"
        PASSWORD_CHANGED = "password_changed", "Password changed"
        ADMIN = "admin", "Revoked by admin"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="refresh_tokens"
    )
    family_id = models.UUIDField(db_index=True)
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_reason = models.CharField(max_length=32, choices=RevokeReason.choices, blank=True)
    replaced_by = models.OneToOneField(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="replaces"
    )
    user_agent = models.CharField(max_length=256, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "revoked_at"])]

    def __str__(self) -> str:
        return f"{self.user} · {self.family_id} · {self.revoked_reason or 'active'}"

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and self.expires_at > timezone.now()
