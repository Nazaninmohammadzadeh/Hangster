import re

from django.core.exceptions import ValidationError

USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_]{3,20}$")

# Names that would be confusing or could impersonate the platform.
RESERVED_USERNAMES = frozenset(
    {
        "admin",
        "administrator",
        "api",
        "guest",
        "hangster",
        "help",
        "login",
        "logout",
        "me",
        "mod",
        "moderator",
        "null",
        "official",
        "register",
        "root",
        "settings",
        "signup",
        "staff",
        "support",
        "system",
        "undefined",
    }
)

DISPLAY_NAME_MAX_LENGTH = 30


def validate_username(value: str) -> None:
    if not USERNAME_PATTERN.fullmatch(value):
        raise ValidationError(
            "Use 3 to 20 letters, numbers or underscores.", code="invalid_username"
        )
    if value.lower() in RESERVED_USERNAMES:
        raise ValidationError("This username is reserved.", code="username_reserved")


def clean_display_name(value: str) -> str:
    """Trim, collapse inner whitespace and reject control characters."""
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ValidationError("Display name can't be empty.", code="display_name_blank")
    if len(cleaned) > DISPLAY_NAME_MAX_LENGTH:
        raise ValidationError(
            f"Use at most {DISPLAY_NAME_MAX_LENGTH} characters.", code="display_name_too_long"
        )
    if any(ord(char) < 32 for char in cleaned):
        raise ValidationError("Display name contains invalid characters.", code="invalid")
    return cleaned
