from django.apps import AppConfig


class CoreConfig(AppConfig):
    """Cross-cutting infrastructure: health checks, clock, realtime protocol helpers."""

    name = "apps.core"
    label = "core"
