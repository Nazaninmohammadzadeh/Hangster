"""
API conventions shared by every DRF endpoint.

Every error response uses one envelope so clients can branch on stable,
machine-readable codes (and translate them) instead of parsing messages:

    {"error": {"code": "validation_error",
               "message": "Invalid input.",
               "fields": {"email": [{"code": "email_taken", "message": "..."}]},
               "retry_after": 30}}          # only for throttled requests

See docs/api.md.
"""

from typing import Any

from django.core.exceptions import PermissionDenied
from django.http import Http404, HttpRequest, JsonResponse
from rest_framework import exceptions
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import exception_handler as drf_exception_handler

NON_FIELD_KEY = api_settings.NON_FIELD_ERRORS_KEY


def error_body(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, **extra}}


def _field_errors(details: Any) -> list[dict[str, str]]:
    """Normalise DRF's error details for one field into [{code, message}]."""
    if isinstance(details, list):
        errors: list[dict[str, str]] = []
        for item in details:
            errors.extend(_field_errors(item))
        return errors
    if isinstance(details, dict) and "message" in details:
        return [{"code": str(details.get("code", "invalid")), "message": str(details["message"])}]
    # Nested serializer errors: keep the first message, the API has no nested input yet.
    return [{"code": "invalid", "message": str(details)}]


def _validation_error_body(exc: exceptions.ValidationError) -> dict[str, Any]:
    details = exc.get_full_details()
    if not isinstance(details, dict):
        details = {NON_FIELD_KEY: details}

    non_field = _field_errors(details.pop(NON_FIELD_KEY, []))
    fields = {name: _field_errors(errors) for name, errors in details.items()}

    if non_field and not fields:
        # A single form-level error, e.g. an invalid password-reset token.
        return error_body(non_field[0]["code"], non_field[0]["message"])
    body = error_body("validation_error", "Invalid input.", fields=fields)
    if non_field:
        body["error"]["errors"] = non_field
    return body


def exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    # DRF maps Django's Http404/PermissionDenied internally; map them here first so
    # they get the envelope too (and never leak a custom Http404 message).
    if isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, PermissionDenied):
        exc = exceptions.PermissionDenied()
    response = drf_exception_handler(exc, context)
    if response is None:
        return None  # unexpected error: let Django log it and return 500

    if isinstance(exc, exceptions.ValidationError):
        response.data = _validation_error_body(exc)
    elif isinstance(exc, exceptions.APIException):
        codes = exc.get_codes()
        code = codes if isinstance(codes, str) else "error"
        extra: dict[str, Any] = {}
        if isinstance(exc, exceptions.Throttled) and exc.wait is not None:
            extra["retry_after"] = int(exc.wait)
        response.data = error_body(code, str(exc.detail), **extra)
    return response


def api_not_found(request: HttpRequest, *args: Any, **kwargs: Any) -> JsonResponse:
    """JSON 404 for unknown /api/ paths (instead of Django's HTML page)."""
    return JsonResponse(error_body("not_found", "Not found."), status=404)


class ScopedThrottle(SimpleRateThrottle):
    """
    Per-client-IP (or per-user) rate limit for one `scope`.

    Reads the rate from the current DRF settings on every instantiation, so
    rates can be tuned per environment and overridden in tests.
    """

    scope: str = ""

    def get_rate(self) -> str | None:
        return api_settings.DEFAULT_THROTTLE_RATES.get(self.scope)

    def get_cache_key(self, request, view) -> str:
        if request.user and request.user.is_authenticated:
            ident = str(request.user.pk)
        else:
            ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class StandardPagination(PageNumberPagination):
    """`?page=N&page_size=M` (max 50). Response: {count, next, previous, results}."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50
