import uuid

import pytest
from django.contrib.auth import get_user_model

from apps.accounts.models import User

pytestmark = pytest.mark.django_db


def test_custom_user_model_is_active():
    assert get_user_model() is User


def test_user_has_uuid_primary_key_and_hashed_password():
    user = User.objects.create_user(username="alice", password="a-strong-test-password")

    assert isinstance(user.pk, uuid.UUID)
    assert user.password != "a-strong-test-password"
    assert user.check_password("a-strong-test-password")
