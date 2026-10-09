"""
Who is connected to a live room right now (docs/game-engine.md → Rooms).

Every authenticated WebSocket is a `GameConnection` row. Clients ping every 20 s and
each ping refreshes the row; a player is online while one of their rows is fresh. A
socket that dies without closing (network loss, a server restart) simply stops being
fresh, and the next heartbeat in the room removes it and tells everyone — so presence
never depends on a disconnect handler having run.

Each change of somebody's presence bumps the session `seq` and is announced to the
room like any other change.
"""

from datetime import datetime, timedelta
from uuid import UUID

from django.db import transaction

from apps.core import clock
from apps.games.models import GameConnection, GamePlayer, GameSession
from apps.games.realtime import announce_change

#: A socket without a heartbeat for this long counts as gone (clients ping every 20 s).
PRESENCE_TIMEOUT = timedelta(seconds=45)


def _fresh(now: datetime):
    return GameConnection.objects.filter(last_seen_at__gte=now - PRESENCE_TIMEOUT)


def online_player_ids(session_id: UUID | str, now: datetime | None = None) -> set[UUID]:
    now = now or clock.utc_now()
    return set(
        _fresh(now).filter(player__session_id=session_id).values_list("player_id", flat=True)
    )


def _is_online(player_id: UUID, now: datetime) -> bool:
    return _fresh(now).filter(player_id=player_id).exists()


def _announce(session: GameSession, *, skip_channel: str | None = None) -> None:
    if session.is_over:
        return
    session.seq += 1
    session.save(update_fields=["seq", "updated_at"])
    announce_change(session.pk, skip_channel=skip_channel)


@transaction.atomic
def socket_opened(player_id: UUID, channel_name: str) -> None:
    """An authenticated socket; the room hears about it (this socket gets the state itself)."""
    now = clock.utc_now()
    player = GamePlayer.objects.get(pk=player_id)
    session = GameSession.objects.select_for_update().get(pk=player.session_id)
    was_online = _is_online(player_id, now)
    GameConnection.objects.update_or_create(
        channel_name=channel_name,
        defaults={"player_id": player_id, "connected_at": now, "last_seen_at": now},
    )
    GamePlayer.objects.filter(pk=player_id).update(last_seen_at=now)
    if not was_online:
        _announce(session, skip_channel=channel_name)


@transaction.atomic
def socket_closed(channel_name: str) -> None:
    connection = GameConnection.objects.filter(channel_name=channel_name).first()
    if connection is None:
        return  # already expired by a heartbeat
    now = clock.utc_now()
    player = GamePlayer.objects.get(pk=connection.player_id)
    session = GameSession.objects.select_for_update().get(pk=player.session_id)
    connection.delete()
    GamePlayer.objects.filter(pk=player.pk).update(last_seen_at=now)
    if not _is_online(player.pk, now):
        _announce(session)


def heartbeat(player_id: UUID, channel_name: str) -> None:
    """A ping from this socket: keep it fresh, and expire the room's sockets that went silent."""
    now = clock.utc_now()
    refreshed = GameConnection.objects.filter(channel_name=channel_name).update(last_seen_at=now)
    if not refreshed:
        # Expired meanwhile (e.g. the phone slept through two pings): it is back.
        socket_opened(player_id, channel_name)
    session_id = GamePlayer.objects.values_list("session_id", flat=True).get(pk=player_id)
    stale = GameConnection.objects.filter(
        player__session_id=session_id, last_seen_at__lt=now - PRESENCE_TIMEOUT
    )
    if stale.exists():
        _expire(session_id, now)


@transaction.atomic
def _expire(session_id: UUID, now: datetime) -> None:
    session = GameSession.objects.select_for_update().get(pk=session_id)
    stale = GameConnection.objects.filter(
        player__session_id=session_id, last_seen_at__lt=now - PRESENCE_TIMEOUT
    )
    players = set(stale.values_list("player_id", flat=True))
    if not players:
        return  # another socket expired them first
    stale.delete()
    if players - online_player_ids(session_id, now):
        _announce(session)
