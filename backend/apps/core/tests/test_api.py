import pytest

pytestmark = pytest.mark.django_db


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
