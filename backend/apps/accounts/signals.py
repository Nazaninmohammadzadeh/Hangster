from django.conf import settings
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.accounts.avatars import random_avatar_key
from apps.accounts.models import Profile
from apps.accounts.validators import DISPLAY_NAME_MAX_LENGTH


@receiver(post_save, sender=settings.AUTH_USER_MODEL, dispatch_uid="accounts_ensure_profile")
def ensure_profile(sender, instance, created, raw=False, **kwargs):
    """Every user has a profile, however it was created (API, admin, createsuperuser)."""
    if created and not raw:
        Profile.objects.get_or_create(
            user=instance,
            defaults={
                "display_name": instance.username[:DISPLAY_NAME_MAX_LENGTH],
                "avatar": random_avatar_key(),
            },
        )
