# Realtime protocol (WebSocket)

Version: **1**. Implemented in Phase 0: the envelope, error format, close codes and the
`/ws/health/` diagnostics socket. Game events are specified here *before* they are built
(Phases 4–10); add or change an event here first, then implement it.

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
does not require restarting the application.

## Close codes

| Code | Meaning                         | Client behaviour                    |
| ---- | ------------------------------- | ----------------------------------- |
| 1000 | normal closure                  | —                                   |
| 1006 | abnormal (network loss)         | reconnect with backoff, then resync |
| 4404 | unknown endpoint                | do not retry (client bug)           |
| 4401 | not authenticated *(planned P4)*| refresh credentials, then retry     |
| 4403 | not allowed in this game *(planned P4)* | stop; show message          |
| 4410 | game finished / expired *(planned P4)* | stop; show final results     |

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

## Endpoint: `/ws/games/<session_id>/` (planned, Phase 4)

Connection carries a credential (account token or guest player token) — never in logs. On
connect the server sends `game.state_sync` with the authoritative state; reconnecting clients
always rely on it rather than replaying missed events.

### Event registry (planned)

| Type                  | Direction | Purpose / key payload fields                                          | Phase |
| --------------------- | --------- | --------------------------------------------------------------------- | ----- |
| `game.state_sync`     | S → C     | full current state for this player: `state`, `players`, current `question`, `ends_at`, `scores`, `last_seq` | 4 |
| `lobby.updated`       | S → C     | `players[]`, `host_id`, `max_players`                                 | 4     |
| `player.joined`       | S → C     | `player { id, nickname, avatar }`                                     | 4     |
| `player.left`         | S → C     | `player_id`, `reason`                                                 | 4     |
| `game.countdown`      | S → C     | `starts_at`                                                           | 5     |
| `question.started`    | S → C     | `question_id`, `number`, `total`, `text`, `options[]`, `image_url?`, `started_at`, `ends_at`, `mode_config` | 5 |
| `answer.submitted`    | S → C     | to the answering player: accepted / rejected + reason                 | 5     |
| `answer.locked`       | S → C     | to everyone: `answered_count` (never who chose what before the end)   | 5     |
| `question.ended`      | S → C     | `question_id`, correct option or vote distribution (mode-specific)    | 5     |
| `results.ready`       | S → C     | per-player result for the question (points, correct, streak)          | 5     |
| `leaderboard.updated` | S → C     | ranked `{ player_id, score, delta }[]`                                | 5     |
| `game.finished`       | S → C     | final standings, mode-specific summary                                | 5     |
| `game.error`          | S → C     | `{ code, message }`                                                   | 4     |
| `game.start`          | C → S     | host only                                                             | 4     |
| `answer.submit`       | C → S     | `question_id`, mode-specific answer; validated server-side            | 5     |
| `game.next`           | C → S     | host only: advance after results                                      | 5     |
