import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts import services
from apps.accounts.models import User
from apps.accounts.tests import DEFAULT_PASSWORD


@pytest.fixture(autouse=True)
def _isolated_cache():
    """Throttle counters live in the cache; never let them leak between tests."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def make_user(db):
    counter = iter(range(1, 10_000))

    def make(**overrides):
        index = next(counter)
        data = {
            "email": f"player{index}@example.com",
            "username": f"player{index}",
            "password": DEFAULT_PASSWORD,
        }
        data.update(overrides)
        return services.register_user(**data)

    return make


@pytest.fixture
def user(make_user):
    return make_user(email="nazanin@example.com", username="nazanin", display_name="Nazanin")


@pytest.fixture
def session(user) -> services.SessionTokens:
    return services.start_session(user)


@pytest.fixture
def auth_client(api_client, session) -> APIClient:
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {session.access}")
    return api_client


@pytest.fixture
def admin_client(client):
    """Django test client logged in to the admin as a superuser."""
    admin = User.objects.create_superuser("boss", "boss@example.com", "a-strong-admin-pass")
    client.force_login(admin)
    return client
