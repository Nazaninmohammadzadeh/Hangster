"""Rate limits for sensitive endpoints (rates: REST_FRAMEWORK DEFAULT_THROTTLE_RATES)."""

from apps.core.api import ScopedThrottle


class LoginThrottle(ScopedThrottle):
    scope = "auth_login"


class RegisterThrottle(ScopedThrottle):
    scope = "auth_register"


class RefreshThrottle(ScopedThrottle):
    scope = "auth_refresh"


class PasswordResetThrottle(ScopedThrottle):
    scope = "password_reset"
