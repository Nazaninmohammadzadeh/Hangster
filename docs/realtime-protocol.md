# Realtime protocol (WebSocket)

Version: **1**. Implemented: the envelope, error format, close codes and the `/ws/health/`
diagnostics socket (Phase 0); the live room socket `/ws/games/<id>/` with auth, state sync,
presence and heartbeat (Phase 4). Later game events are specified here *before* they are
built (Phases 5–10); add or change an event here first, then implement it.

## Transport

- URL: `ws(s)://<api-host>/ws/<endpoint>/` served by the Django ASGI app (Channels).
- One JSON object per text frame; binary frames are rejected (`unsupported_frame`).
- Maximum message/frame size: 1 MiB (Daphne default ≥ 4.2.2). Game payloads must stay small
  (master plan §50–51): never send whole quizzes, profiles or history.
- Browsers send `Origin`; the server validates it against `WS_ALLOWED_ORIGINS`.

## Envelope

Server → client **events**:

```json
{
  "v": 1,
  "type": "question.started",
  "ts": "2026-10-02T10:00:00.123Z",
  "seq": 42,
  "request_id": "c-17",
  "payload": {}
}
```

| Field        | Required | Meaning                                                                 |
| ------------ | -------- | ----------------------------------------------------------------------- |
| `v`          | yes      | protocol version; clients ignore events with an unknown major version   |
| `type`       | yes      | `<domain>.<event>`, lowercase, from the registry below                  |
| `ts`         | yes      | server time when the event was built (UTC, ms precision, `Z`)           |
| `seq`        | game only| per-session monotonic sequence; clients drop `seq ≤ last_seq` (duplicates / out of order) and resync on gaps |
| `request_id` | no       | echoes the client command this event answers                            |
| `payload`    | yes      | event-specific object (may be empty)                                    |

Client → server **commands**:

```json
{ "type": "answer.submit", "request_id": "c-18", "payload": { "option_id": "…" } }
```

`request_id`: optional string, 1–64 characters, chosen by the client to correlate replies.

## Errors

Protocol and validation errors are events named `<domain>.error`:

```json
{ "v": 1, "type": "health.error", "ts": "…", "request_id": "c-3",
  "payload": { "code": "invalid_json", "message": "Message is not valid JSON." } }
```

| Code                 | When                                                     |
| -------------------- | -------------------------------------------------------- |
| `unsupported_frame`  | binary frame received                                    |
| `invalid_json`       | text frame is not JSON                                   |
| `invalid_message`    | JSON is not an object                                    |
| `invalid_request_id` | `request_id` not a 1–64 character string                 |
| `unknown_type`       | command type not supported on this socket                |
| `channel_layer_unavailable` | Redis/channel layer failed while handling the command; retry later |

The socket stays open after an error event; only the offending message is rejected.
Infrastructure failures are reported as error events rather than closing the socket with 1011.

Redis connections used by the channel layer are self-healing (health check before reuse +
reconnect-and-retry, see `backend/config/redis_options.py`), so a Redis restart or failover
does not require restarting the application. Their socket timeout (15 s) must stay longer
than the channel layer's blocking receive (5 s); otherwise every idle consumer crashes with
1011 (ADR-0032).

## Close codes

| Code | Meaning                         | Client behaviour                    |
| ---- | ------------------------------- | ----------------------------------- |
| 1000 | normal closure                  | —                                   |
| 1006 | abnormal (network loss)         | reconnect with backoff, then resync |
| 1011 | server error                    | reconnect with backoff, then resync |
| 4404 | unknown endpoint, or unknown game on `/ws/games/` | stop (do not retry)  |
| 4401 | not authenticated: no/invalid `game.auth` within 10 s, or a token that is not a player of this game | stop; the seat is gone — join again |
| 4403 | not allowed in this game (the player left, or the game is not a live room) | stop; show message |
| 4410 | game over (finished, abandoned or cancelled) — sent right after the final `game.state_sync` | stop; show the final state |

Clients treat 4401, 4403, 4404 and 4410 as final and never reconnect after them; every other
close (including 1006/1011) reconnects with backoff 1 → 2 → 4 → 8 → 10 s.

The server accepts the handshake before closing with a 44xx code, because browsers and React
Native cannot read the HTTP status of a rejected handshake (they only see 1006).

## Endpoint: `/ws/health/` (implemented, Phase 0)

Diagnostics used by the system status cards on mobile and web.

| Direction | Type           | Payload                                       |
| --------- | -------------- | --------------------------------------------- |
| S → C     | `health.hello` | `{ "server_time": "…Z", "protocol_version": 1 }` sent on connect |
| C → S     | `health.ping`  | `{}` (with `request_id`)                      |
| S → C     | `health.pong`  | `{ "server_time": "…Z" }` (echoes `request_id`) |
| S → C     | `health.error` | `{ "code", "message" }`                       |

The pong is routed through the channel layer, so a pong proves socket + consumer + Redis.
Clients estimate their clock offset as `server_time − (sent_at + received_at) / 2` — the same
technique the game timer uses.

## Endpoint: `/ws/games/<session_id>/` (implemented, Phase 4)

One socket per player and device for a **live room** (`kind: "live"`). Seats are taken over
REST first (`POST /api/games/live/` or `/api/games/join/`, see [api.md](api.md)); the socket
only carries the seat's player token. Implementation: `backend/apps/games/consumers.py`.

1. **Authenticate in the first message.** The client connects, then sends
   `{"type": "game.auth", "request_id": "auth", "payload": {"token": "<player token>"}}`.
   The token never goes into the URL, so it never lands in access logs. Anything else before
   a valid `game.auth`, or nothing within 10 s, closes the socket with 4401 (4404 if the game
   does not exist).
2. **State sync.** After auth the server marks the player online and sends
   `game.state_sync` (echoing the auth `request_id`) — the same object `GET /api/games/<id>/`
   returns, as this player may see it. Every committed change in the room (join, leave,
   presence, start, close) sends every connected player a new `game.state_sync`.
3. **Presence.** A player is `online` while at least one of their sockets is authenticated.
   Closing the socket (or the connection dropping) marks them offline for everyone. Clients
   keep the socket only while the room screen is shown and the app is in the foreground, so
   a phone in the background appears offline.
4. **Reconnect = resync.** A reconnecting client authenticates again and gets the current
   state; nothing is replayed. Events carry the session `seq`; clients keep the highest
   `seq` they have seen and ignore older ones.
5. **Heartbeat.** Clients send `game.ping` every 20 s; the server answers `game.pong`
   `{ "server_time" }`. No pong within 10 s → the client closes the socket and reconnects
   (this replaces connections that died silently, e.g. after airplane mode).

Room changes reach the sockets through the Channels group `game.<session_id>`: the change is
committed, then (`transaction.on_commit`) a `game.changed` notice goes to the group, and each
consumer sends its own player a fresh `game.state_sync` — so a player only ever receives the
state as they may see it. The socket that caused a presence change skips the notice and gets
the state directly.

### Event registry

| Type                  | Direction | Purpose / key payload fields                                          | Phase |
| --------------------- | --------- | --------------------------------------------------------------------- | ----- |
| `game.auth`           | C → S     | `{ token }` — must be the first message                               | 4 ✅  |
| `game.state_sync`     | S → C     | full current state for this player (the REST game object): `state`, `seq`, `room { code, max_players, min_players, countdown_ends_at }`, `players [{ id, nickname, avatar, is_host, online }]`, `me { id, is_host, left }`, `question`, `result`, `summary`, `server_time` | 4 ✅ |
| `game.ping`           | C → S     | `{}` (with `request_id`)                                              | 4 ✅  |
| `game.pong`           | S → C     | `{ server_time }` (echoes `request_id`)                               | 4 ✅  |
| `game.error`          | S → C     | `{ code, message }` (`unknown_type`, `channel_layer_unavailable`, envelope errors) | 4 ✅ |
| ~~`lobby.updated`~~, ~~`player.joined`~~, ~~`player.left`~~ | S → C | superseded by `game.state_sync` (ADR-0031) | — |
| ~~`game.countdown`~~  | S → C     | superseded by `room.countdown_ends_at` in `game.state_sync` (ADR-0031) | — |
| `question.started`    | S → C     | `question_id`, `number`, `total`, `text`, `options[]`, `image_url?`, `started_at`, `ends_at`, `mode_config` | 5 |
| `answer.submitted`    | S → C     | to the answering player: accepted / rejected + reason                 | 5     |
| `answer.locked`       | S → C     | to everyone: `answered_count` (never who chose what before the end)   | 5     |
| `question.ended`      | S → C     | `question_id`, correct option or vote distribution (mode-specific)    | 5     |
| `results.ready`       | S → C     | per-player result for the question (points, correct, streak)          | 5     |
| `leaderboard.updated` | S → C     | ranked `{ player_id, score, delta }[]`                                | 5     |
| `game.finished`       | S → C     | final standings, mode-specific summary                                | 5     |
| ~~`game.start`~~      | C → S     | replaced by `POST /api/games/<id>/start/` (host only, ADR-0031)       | —     |
| `answer.submit`       | C → S     | `question_id`, mode-specific answer; validated server-side            | 5     |
| `game.next`           | C → S     | host only: advance after results                                      | 5     |
