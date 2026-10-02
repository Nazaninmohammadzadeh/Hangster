import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """
    Project user model, defined before the first migration on purpose: Django
    cannot cleanly swap AUTH_USER_MODEL once tables exist.

    UUID primary keys keep user ids non-enumerable in public APIs. Profile data
    (display name, avatar, XP, privacy) is added in Phase 1 and later.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
