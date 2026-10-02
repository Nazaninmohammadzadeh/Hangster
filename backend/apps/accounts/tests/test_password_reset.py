import re
from urllib.parse import parse_qs, urlparse

import pytest
from django.core import mail
from django.test import override_settings

from apps.accounts import services
from apps.accounts.models import RefreshToken

pytestmark = pytest.mark.django_db

REQUEST_URL = "/api/auth/password-reset/"
CONFIRM_URL = "/api/auth/password-reset/confirm/"
NEW_PASSWORD = "a-brand-new-passphrase"


def request_reset(client, email):
    return client.post(REQUEST_URL, {"email": email}, format="json")


def reset_link_params(message) -> dict[str, str]:
    url = re.search(r"https?://\S+", message.body).group(0)
    query = parse_qs(urlparse(url).query)
    return {"uid": query["uid"][0], "token": query["token"][0], "url": url}


@override_settings(FRONTEND_URL="https://play.example.com")
def test_known_email_receives_a_link_to_the_web_app(api_client, user):
    response = request_reset(api_client, "NAZANIN@example.com")

    assert response.status_code == 202
    assert len(mail.outbox) == 1
    message = mail.outbox[0]
    assert message.to == ["nazanin@example.com"]
    assert "Reset your Hangster password" in message.subject
    assert "Hi Nazanin" in message.body
    assert reset_link_params(message)["url"].startswith("https://play.example.com/reset-password?")


def test_unknown_email_gets_the_same_answer_and_no_mail(api_client, user):
    known = request_reset(api_client, "nazanin@example.com")
    mail.outbox.clear()

    unknown = request_reset(api_client, "nobody@example.com")

    assert unknown.status_code == known.status_code == 202
    assert unknown.json() == known.json()
    assert mail.outbox == []


def test_mail_failure_does_not_reveal_the_account(api_client, user, monkeypatch, caplog):
    unknown = request_reset(api_client, "nobody@example.com")

    def broken_send(self, fail_silently=False):
        raise ConnectionRefusedError("SMTP server is down")

    monkeypatch.setattr("django.core.mail.EmailMultiAlternatives.send", broken_send)
    known = request_reset(api_client, user.email)

    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert "could not be sent" in caplog.text


def test_disabled_account_gets_no_mail(api_client, user):
    user.is_active = False
    user.save()

    request_reset(api_client, "nazanin@example.com")

    assert mail.outbox == []


def test_confirm_sets_the_password_and_signs_out_every_device(api_client, user):
    phone = services.start_session(user)
    request_reset(api_client, user.email)
    params = reset_link_params(mail.outbox[0])

    response = api_client.post(
        CONFIRM_URL,
        {"uid": params["uid"], "token": params["token"], "new_password": NEW_PASSWORD},
        format="json",
    )

    assert response.status_code == 204
    user.refresh_from_db()
    assert user.check_password(NEW_PASSWORD)
    assert not RefreshToken.objects.filter(user=user, revoked_at__isnull=True).exists()
    old_session = api_client.post("/api/auth/refresh/", {"refresh": phone.refresh}, format="json")
    assert old_session.status_code == 401
    login = api_client.post(
        "/api/auth/login/", {"identifier": "nazanin", "password": NEW_PASSWORD}, format="json"
    )
    assert login.status_code == 200


def test_reset_link_works_only_once(api_client, user):
    request_reset(api_client, user.email)
    params = reset_link_params(mail.outbox[0])
    body = {"uid": params["uid"], "token": params["token"], "new_password": NEW_PASSWORD}
    api_client.post(CONFIRM_URL, body, format="json")

    second = api_client.post(
        CONFIRM_URL, {**body, "new_password": "another-new-passphrase"}, format="json"
    )

    assert second.status_code == 400
    assert second.json()["error"]["code"] == "invalid_token"


@pytest.mark.parametrize(("uid", "token"), [("bogus", "bogus"), ("", "x"), ("MTIz", "set-by-test")])
def test_invalid_links_are_rejected(api_client, user, uid, token):
    response = api_client.post(
        CONFIRM_URL, {"uid": uid, "token": token, "new_password": NEW_PASSWORD}, format="json"
    )

    assert response.status_code == 400
    assert response.json()["error"]["code"] in {"invalid_token", "validation_error"}


def test_weak_new_password_is_rejected_and_link_stays_valid(api_client, user):
    request_reset(api_client, user.email)
    params = reset_link_params(mail.outbox[0])

    weak = api_client.post(
        CONFIRM_URL,
        {"uid": params["uid"], "token": params["token"], "new_password": "123"},
        format="json",
    )
    assert weak.status_code == 400
    assert weak.json()["error"]["fields"]["new_password"][0]["code"] == "password_too_short"

    retry = api_client.post(
        CONFIRM_URL,
        {"uid": params["uid"], "token": params["token"], "new_password": NEW_PASSWORD},
        format="json",
    )
    assert retry.status_code == 204
