# Realtime protocol (WebSocket)

Version: **1**. Implemented: the envelope, error format, close codes and the `/ws/health/`
diagnostics socket (Phase 0); the live room socket `/ws/games/<id>/` with auth, state sync,
presence and heartbeat (Phase 4), live play through the same state sync (Phase 5). Events
are specified here *before* they are built; add or change an event here first, then
implement it.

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

## Endpoint: `/ws/games/<session_id>/` (implemented, Phases 4–5)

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
   presence, start, every phase of play, every answer, close) sends every connected player a
   new `game.state_sync`. Changes that arrive while a sync is being built are merged into the
   next one, so a burst (everyone answering at once) costs a few syncs, not one per change.
3. **Presence.** A player is `online` while one of their authenticated sockets is fresh:
   each `game.ping` refreshes it, and a socket without a heartbeat for 45 s expires (the next
   heartbeat of anyone in the room removes it and everyone is told). Closing the socket marks
   the player offline at once. Clients keep the socket only while the room screen is shown and
   the app is in the foreground, so a phone in the background appears offline. A socket that
   died silently (network loss, server restart) therefore never keeps a player "online".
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

**Server timer.** Each phase of play ends at a deadline stored with the game (`phase_ends_at`,
or the open question's `ends_at` + 750 ms answer grace). Every connected socket wakes up just
after the next deadline and asks the game to move on; the first one does it (under the row
lock), the others find nothing due. Requests and newly authenticated sockets also catch up
first. So the room moves on even when the host is gone, and a timer that fires late or twice
changes nothing — the deadline in the database decides.

**Commands stay on REST** (ADR-0031): answering (`POST /api/games/<id>/answers/`), the host
moving on early (`POST …/next/ {after, phase}`), start and leave. The REST response is the new
state for the caller; everyone else gets it over the socket.

### Play payload (in `game.state_sync`)

| State | What the player sees |
| --- | --- |
| `countdown` | `phase_ends_at`: when question 1 opens |
| `question_active` | `question { number, type, text, image_url, options [{id, text}], time_limit_seconds, points, started_at, ends_at, selected_option, answered_count, player_count }` — `selected_option` is only the player's own choice; nobody sees other choices before the end |
| `question_ended` | the same `question`, `result` (own: `outcome`, `selected_option`, `correct_option`, `points`, `explanation`; null for a screen host), `reveal { correct_option, explanation, distribution [{option_id, count}] }`, `phase_ends_at` (end of the reveal, 6 s) |
| `leaderboard` | `standings [{ id, nickname, avatar, score, delta, rank }]` (`delta`: points of the last question; equal scores share a rank), `phase_ends_at` (5 s) |
| `finished` | `standings`, `summary` (own answers; null for a screen host); the socket then closes with 4410 |

`scored` (top level) is `false` for opinion modes (This or That, Phase 6; Would You Rather,
Phase 7). They differ as follows:

| State | Opinion modes (`scored: false`) |
| --- | --- |
| `question_active` | `points: 0`; any option counts |
| `question_ended` | `result.outcome: "voted"` (or `"timeout"`), no `correct_option`; `reveal.distribution[]` adds `voters [{id, nickname, avatar}]` — who chose what is the point of the game; `reveal.majority_option` (null on a tie). Every mode's distribution has `percent` (whole numbers adding up to 100) |
| `leaderboard` | never — the reveal leads straight to the next question |
| `finished` | no `standings`/`summary`; `group_results { questions [{number, text, options [{id, text, count, percent}], majority_option, selected_option}], most_united, most_divisive, best_pair {players, same, of} }` for everyone and `my_results { question_count, votes, with_majority, best_match {player, same, of} }` (null for a screen host) |

### Event registry

| Type                  | Direction | Purpose / key payload fields                                          | Phase |
| --------------------- | --------- | --------------------------------------------------------------------- | ----- |
| `game.auth`           | C → S     | `{ token }` — must be the first message                               | 4 ✅  |
| `game.state_sync`     | S → C     | full current state for this player (the REST game object): `state`, `seq`, `phase_ends_at`, `room { code, max_players, min_players, host { …player, plays } }`, `players [{ id, nickname, avatar, is_host, online }]`, `me { id, is_host, plays, left }`, `question`, `result`, `reveal`, `standings`, `summary`, `server_time` | 4–5 ✅ |
| `game.ping`           | C → S     | `{}` (with `request_id`)                                              | 4 ✅  |
| `game.pong`           | S → C     | `{ server_time }` (echoes `request_id`)                               | 4 ✅  |
| `game.error`          | S → C     | `{ code, message }` (`unknown_type`, `channel_layer_unavailable`, envelope errors) | 4 ✅ |
| ~~`lobby.updated`~~, ~~`player.joined`~~, ~~`player.left`~~ | S → C | superseded by `game.state_sync` (ADR-0031) | — |
| ~~`game.countdown`~~  | S → C     | superseded by `phase_ends_at` in `game.state_sync` (ADR-0031) | — |
| ~~`question.started`~~, ~~`answer.locked`~~, ~~`question.ended`~~, ~~`results.ready`~~, ~~`leaderboard.updated`~~, ~~`game.finished`~~ | S → C | superseded by `game.state_sync` with the play payload above (ADR-0034) | — |
| ~~`answer.submitted`~~ | S → C    | the REST answer response is the answering player's acknowledgement (ADR-0034) | — |
| ~~`game.start`~~, ~~`answer.submit`~~, ~~`game.next`~~ | C → S | REST: `start/`, `answers/`, `next/` (ADR-0031, ADR-0034) | — |
