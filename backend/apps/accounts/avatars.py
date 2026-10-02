"""
Preset avatars: no uploads needed, fast to pick, identical on every client.

The server is the single source of truth (GET /api/profiles/avatars/); clients
render `emoji` on a circle filled with `color`. Guests joining a game will pick
from the same set. Uploaded images can be added later as a separate field.
"""

import secrets
from dataclasses import asdict, dataclass


@dataclass(frozen=True, slots=True)
class Avatar:
    key: str
    emoji: str
    color: str

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


AVATARS: tuple[Avatar, ...] = (
    Avatar("fox", "🦊", "#F97316"),
    Avatar("panda", "🐼", "#64748B"),
    Avatar("octopus", "🐙", "#EC4899"),
    Avatar("frog", "🐸", "#22C55E"),
    Avatar("unicorn", "🦄", "#A855F7"),
    Avatar("cat", "🐱", "#F59E0B"),
    Avatar("dog", "🐶", "#B45309"),
    Avatar("owl", "🦉", "#78716C"),
    Avatar("penguin", "🐧", "#0EA5E9"),
    Avatar("tiger", "🐯", "#EA580C"),
    Avatar("alien", "👽", "#10B981"),
    Avatar("robot", "🤖", "#6366F1"),
)

AVATARS_BY_KEY: dict[str, Avatar] = {avatar.key: avatar for avatar in AVATARS}
AVATAR_CHOICES = [(avatar.key, avatar.key) for avatar in AVATARS]
DEFAULT_AVATAR = AVATARS[0].key


def random_avatar_key() -> str:
    return secrets.choice(AVATARS).key


def get_avatar(key: str) -> Avatar:
    return AVATARS_BY_KEY.get(key, AVATARS_BY_KEY[DEFAULT_AVATAR])
