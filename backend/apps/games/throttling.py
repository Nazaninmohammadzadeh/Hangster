"""Rate limits for game endpoints (rates: REST_FRAMEWORK DEFAULT_THROTTLE_RATES)."""

from apps.core.api import ScopedThrottle


class GameStartThrottle(ScopedThrottle):
    scope = "game_start"


class GameJoinThrottle(ScopedThrottle):
    """Joining by code: generous for people, slow for anyone guessing codes."""

    scope = "game_join"


class GameActionThrottle(ScopedThrottle):
    """Reading state, answering, next, quit — generous; the state machine bounds real use."""

    scope = "game_action"
