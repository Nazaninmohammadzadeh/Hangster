from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin
from django.utils import timezone

from apps.accounts.models import Profile, RefreshToken, User


class ProfileInline(admin.StackedInline):
    model = Profile
    can_delete = False
    fields = ["display_name", "avatar", "created_at", "updated_at"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(User)
class HangsterUserAdmin(UserAdmin):
    inlines = [ProfileInline]
    list_display = ["username", "email", "display_name", "is_active", "is_staff", "date_joined"]
    list_select_related = ["profile"]
    search_fields = ["username", "email", "profile__display_name"]
    ordering = ["-date_joined"]

    @admin.display(description="Display name", ordering="profile__display_name")
    def display_name(self, user: User) -> str:
        return user.profile.display_name


@admin.register(RefreshToken)
class RefreshTokenAdmin(admin.ModelAdmin):
    """Read-only view of sessions; admins can revoke them (sign a device out)."""

    list_display = ["user", "family_id", "created_at", "expires_at", "revoked_at", "revoked_reason"]
    list_filter = ["revoked_reason"]
    search_fields = ["user__username", "user__email", "family_id"]
    list_select_related = ["user"]
    readonly_fields = [field.name for field in RefreshToken._meta.fields]
    actions = ["revoke_sessions"]

    def has_add_permission(self, request) -> bool:
        return False

    @admin.action(description="Revoke selected sessions")
    def revoke_sessions(self, request, queryset):
        families = queryset.values_list("family_id", flat=True)
        count = RefreshToken.objects.filter(family_id__in=families, revoked_at__isnull=True).update(
            revoked_at=timezone.now(), revoked_reason=RefreshToken.RevokeReason.ADMIN
        )
        self.message_user(request, f"Revoked {count} token(s).", messages.SUCCESS)
