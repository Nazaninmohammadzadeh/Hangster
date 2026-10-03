"""
Who is playing: the player token, or the signed-in owner.

Game requests carry `Authorization: Player <token>` (issued when the game
starts; guests have nothing else). The signed-in owner of a game may also read
it with their access token, e.g. from their history on another visit.
"""

from rest_framework.authentication import get_authorization_header

from apps.games.models import GamePlayer, GameSession
from apps.games.services import hash_player_token

KEYWORD = b"player"


def player_token_from(request) -> str | None:
    parts = get_authorization_header(request).split()
    if len(parts) != 2 or parts[0].lower() != KEYWORD:
        return None
    try:
        return parts[1].decode()
    except UnicodeDecodeError:
        return None


def resolve_player(request, session: GameSession) -> GamePlayer | None:
    token = player_token_from(request)
    if token:
        return session.players.filter(token_hash=hash_player_token(token)).first()
    if request.user and request.user.is_authenticated:
        return session.players.filter(user=request.user).first()
    return None
