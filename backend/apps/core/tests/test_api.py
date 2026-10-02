import pytest
from django.core.exceptions import PermissionDenied
from django.http import Http404
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

pytestmark = pytest.mark.django_db


class RaisingView(APIView):
    """Raises the Django (not DRF) exception it is given."""

    authentication_classes = []
    permission_classes = []
    error: Exception | None = None

    def get(self, request):
        raise self.error


def test_unknown_api_path_returns_json_404(client):
    response = client.get("/api/does-not-exist/")

    assert response.status_code == 404
    assert response["Content-Type"] == "application/json"
    assert response.json() == {"error": {"code": "not_found", "message": "Not found."}}


def test_wrong_method_uses_the_error_envelope(api_client):
    response = api_client.get("/api/auth/login/")

    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


def test_malformed_json_uses_the_error_envelope(api_client):
    response = api_client.post(
        "/api/auth/login/", data="{not json", content_type="application/json"
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "parse_error"


@pytest.mark.parametrize(
    ("error", "status", "body"),
    [
        (
            Http404("No Quiz matches the given query."),
            404,
            {"error": {"code": "not_found", "message": "Not found."}},
        ),
        (
            PermissionDenied(),
            403,
            {
                "error": {
                    "code": "permission_denied",
                    "message": "You do not have permission to perform this action.",
                }
            },
        ),
    ],
)
def test_django_exceptions_in_api_views_use_the_error_envelope(error, status, body):
    view = RaisingView.as_view(error=error)

    response = view(APIRequestFactory().get("/api/anything/"))

    assert response.status_code == status
    assert response.data == body
