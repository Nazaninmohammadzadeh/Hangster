from django.apps import AppConfig


class GamesConfig(AppConfig):
    """Game sessions and the server-authoritative engine (solo now, live rooms from Phase 4)."""

    name = "apps.games"
    label = "games"
    verbose_name = "Games"

    def ready(self) -> None:
        from apps.games import receivers  # noqa: F401 (connects the signal receivers)
