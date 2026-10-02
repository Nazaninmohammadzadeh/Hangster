from django.conf import settings
from django.http import HttpRequest, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from apps.core.clock import server_now_iso
from apps.core.health import run_health_checks


def _service_info() -> dict[str, str]:
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.APP_ENVIRONMENT,
        "server_time": server_now_iso(),
    }


@never_cache
@require_GET
def liveness(request: HttpRequest) -> JsonResponse:
    """Process is up. Does not touch dependencies (for container liveness probes)."""
    return JsonResponse({"status": "ok", **_service_info()})


@never_cache
@require_GET
async def health(request: HttpRequest) -> JsonResponse:
    """Readiness: database, Redis and channel layer. 200 when all pass, else 503."""
    results = await run_health_checks()
    healthy = all(result.ok for result in results)
    body = {
        "status": "ok" if healthy else "degraded",
        **_service_info(),
        "checks": {r.name: r.as_dict(expose_errors=settings.DEBUG) for r in results},
    }
    return JsonResponse(body, status=200 if healthy else 503)
