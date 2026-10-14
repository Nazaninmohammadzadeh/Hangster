# REST API

Base path `/api/`. JSON only (`Content-Type: application/json`). Field names are snake_case;
timestamps are UTC ISO-8601 ending in `Z`. **Every path ends with a slash.** Unknown `/api/`
paths return a JSON 404.

Authenticated endpoints expect `Authorization: Bearer <access token>`.

## Error envelope

Every error has the same shape. Clients branch on `code` (stable) and translate it; `message`
is English fallback text.

```json
{
  "error": {
    "code": "validation_error",
    "message": "Invalid input.",
    "fields": {
      "email": [{ "code": "email_taken", "message": "An account with this email already exists." }]
    }
  }
}
```

- Validation errors: `code: "validation_error"` with per-field errors. A single form-level
  problem is returned as its own code instead (e.g. `invalid_token`).
- Throttled (429): `code: "throttled"`, `retry_after` seconds, plus a `Retry-After` header.
- Other codes: `not_authenticated`, `authentication_failed`, `permission_denied`, `not_found`,
  `method_not_allowed`, `parse_error`, `unsupported_media_type`.

### Codes used by auth and profiles

| Code | Where | Meaning |
| --- | --- | --- |
| `invalid_credentials` | login (401) | wrong identifier or password, or disabled account (one generic answer) |
| `email_taken`, `username_taken` | register | already used (case-insensitive) |
| `invalid_username`, `username_reserved` | register | 3–20 of `A–Z a–z 0–9 _`; reserved names refused |
| `password_too_short`, `password_too_common`, `password_entirely_numeric`, `password_too_similar` | register, reset | Django password validators |
| `display_name_blank`, `display_name_too_long` | register, profile | 1–30 characters after trimming |
| `invalid_avatar` | profile | not one of `/api/profiles/avatars/` |
| `token_expired`, `token_invalid`, `token_revoked`, `user_inactive` | any authenticated call (401), refresh | see token lifecycle |
| `invalid_token` | password reset confirm | link invalid, expired or already used |

## Auth — `/api/auth/`

All are public (no access token needed) and rate limited per client IP.

| Method & path | Body | Success | Rate limit (default) |
| --- | --- | --- | --- |
| `POST register/` | `email`, `username`, `password`, `display_name?` | 201 `{user, tokens}` (signed in) | 20/hour |
| `POST login/` | `identifier` (email or username), `password` | 200 `{user, tokens}` | 10/min |
| `POST refresh/` | `refresh` | 200 `{tokens}` (rotated pair) | 60/min |
| `POST logout/` | `refresh` | 204 (session revoked; unknown tokens ignored) | 60/min |
| `POST password-reset/` | `email` | 202 always (no account enumeration) | 5/hour |
| `POST password-reset/confirm/` | `uid`, `token`, `new_password` | 204 (all sessions revoked) | 5/hour |

`tokens`:

```json
{
  "access": "<JWT>",
  "access_expires_at": "2026-10-02T12:15:00Z",
  "access_expires_in": 900,
  "refresh": "<opaque>",
  "refresh_expires_at": "2026-11-01T12:00:00Z",
  "token_type": "Bearer"
}
```

## Profiles — `/api/profiles/`

| Method & path | Auth | Body | Response |
| --- | --- | --- | --- |
| `GET me/` | yes | — | `Me` |
| `PATCH me/` | yes | `display_name?`, `avatar?` | `Me` (username and email are not editable here) |
| `GET avatars/` | no | — | `[{key, emoji, color}]` |

`Me`:

```json
{
  "id": "9c1f…",
  "username": "nazanin",
  "email": "nazanin@example.com",
  "display_name": "Nazanin",
  "avatar": { "key": "fox", "emoji": "🦊", "color": "#F97316" },
  "date_joined": "2026-10-02T12:00:00.123456Z"
}
```

## Catalog — categories, discovery, quizzes

Public, read-only, no access token needed (`/api/categories/`, `/api/discover/` and the list
ignore an `Authorization` header, so a stale token never breaks browsing). Questions and answers
are **never** part of these responses; they reach clients only through gameplay (Phase 3+).

| Method & path | Response |
| --- | --- |
| `GET categories/` | `[Category]` — active categories that have at least one listed quiz |
| `GET discover/` | `{featured, party, trending, new: [QuizCard], categories: [Category]}` |
| `GET quizzes/` | paginated `QuizCard`s (search, filters, ordering — below) |
| `GET quizzes/<slug>/` | `QuizDetail` |

**Visibility.** Listed = `published` + `public` + active category. `unlisted` quizzes open by
their link (slug) but never appear in lists. `private`, `draft` and `archived` quizzes are visible
to their author only (send the access token); everyone else gets `404 not_found`, so their
existence is not revealed. Archiving a quiz (or taking it back to draft) in the admin also ends its unfinished games (`cancelled`, see Games).

**Discover sections** (up to 10 each): `featured` (newest first), `party` (social modes:
this or that, would you rather, most likely to, who knows me, couple match), `trending` (only
quizzes that were actually played — empty until people play), `new`.

**`GET quizzes/` query parameters** (all optional; invalid values → 400 `validation_error`
with the field in `fields`):

| Param | Values |
| --- | --- |
| `q` | ≤ 100 chars; every word (max 5) must appear in the title, description or category name (case-insensitive) |
| `category` | category slug |
| `mode` | `classic_quiz`, `true_false`, `this_or_that`, `would_you_rather`, `most_likely_to`, `who_knows_me`, `couple_match` |
| `language` | content language, e.g. `en` |
| `live` | `true`: only quizzes whose mode can be played in a live room already (registry) |
| `ordering` | `trending` (default: plays, likes, newest, title), `popular` (likes, plays, newest, title), `new` (newest, title) |
| `page`, `page_size` | page number (out of range → 404), page size 20 by default, max 50 |

Paginated responses: `{"count": 15, "next": "<url>|null", "previous": "<url>|null", "results": […]}`.
Search is rate limited per client: `THROTTLE_CATALOG_SEARCH`, default 120/min.

`Category`:

```json
{ "slug": "geography", "name": "Geography", "emoji": "🌍", "color": "#0EA5E9",
  "description": "Countries, capitals and the world map.", "quiz_count": 1 }
```

`QuizCard` (`author` is null for official Hangster content; `cover` falls back to the category's
emoji and color; counters are real — a new quiz has `play_count: 0`):

```json
{
  "id": "6aa1b963-…", "slug": "world-capitals", "title": "World Capitals",
  "game_mode": "classic_quiz", "language": "en",
  "category": { "slug": "geography", "name": "Geography", "emoji": "🌍", "color": "#0EA5E9" },
  "cover": { "emoji": "🗺️", "color": "#0EA5E9", "image_url": "" },
  "question_count": 10, "play_count": 0, "is_official": true, "author": null
}
```

`QuizDetail` = `QuizCard` plus:

```json
{
  "description": "From Ottawa to Canberra: …", "like_count": 0,
  "estimated_duration_seconds": 200,
  "is_social": false, "is_solo_playable": true, "is_live_playable": true, "min_players": 1,
  "status": "published", "visibility": "public", "is_owner": false,
  "published_at": "2026-10-02T20:41:07.512345Z"
}
```

`estimated_duration_seconds` is the sum of the question time limits; `is_social`,
`is_solo_playable`, `is_live_playable` and `min_players` come from the game mode registry
([game-engine.md](game-engine.md#game-mode-registry)).

## Games — `/api/games/`

Solo play (Phase 3) and live rooms (Phase 4, [below](#live-rooms)). The server owns the state,
the timing and the score; clients render the state they receive and send intents. Live rooms
reuse the same state object and player tokens, and push changes over the
[game socket](realtime-protocol.md#endpoint-wsgamessession_id-implemented-phase-4).

| Method & path | Who | Body | Response |
| --- | --- | --- | --- |
| `POST solo/` | anyone (send the access token when signed in, so the game joins the history) | `{quiz: "<slug>"}` | 201 `{player_token, game: GameState}` |
| `GET <id>/` | the game's player | — | `GameState` |
| `POST <id>/answers/` | player | `{question: <number>, option: "<option id>"}` | `GameState` (question ended, with `result`) |
| `POST <id>/next/` | player | `{after: <number>}` | `GameState` (next question, or finished with `summary`) |
| `POST <id>/abandon/` | player | — | `GameState` (`abandoned`) |
| `GET history/` | signed in | — | paginated finished games of the account, newest first |

**Who is the player.** `POST solo/` returns a `player_token` once (only its SHA-256 is stored).
Every game request sends `Authorization: Player <player_token>`. The signed-in owner of a game
may instead use their access token (`Bearer`), e.g. to open a finished game from the history.
Anybody else — including other players' tokens — gets `404 not_found`.

**Rules.** Only `published` quizzes the caller may see can be played; only solo-playable modes
(`classic_quiz`, `true_false`). Questions are copied into the game when it starts, so later quiz
edits never change it. One answer per question. An answer counts if the server receives it no
later than `ends_at` + 750 ms (network grace; clients stop taking taps at `ends_at`). A question
nobody answered in time is closed by the next request that touches the game (`timeout`).
`next` is idempotent: `{after: n}` only advances from question `n`, so a retried request never
skips a question. A completed game adds 1 to the quiz's `play_count`; abandoned games don't.

| Code | Status | When |
| --- | --- | --- |
| `not_solo_playable` | 400 | the quiz's mode needs a group |
| `quiz_not_playable` | 409 | the quiz has no questions |
| `invalid_option` | 400 | the option is not one of the question's |
| `not_current_question` | 409 | answering a question that isn't the current one |
| `already_answered` | 409 | second answer to the same question |
| `too_late` | 409 | received after `ends_at` + grace (the question is then closed) |
| `game_over` | 409 | the game is finished, abandoned or cancelled |

Rate limits per client: start 30/min (`THROTTLE_GAME_START`), other game requests 240/min
(`THROTTLE_GAME_ACTION`).

`GameState` (`question_active`; times are server times with milliseconds):

```json
{
  "id": "71a2ca33-…", "kind": "solo", "mode": "classic_quiz",
  "state": "question_active", "seq": 3,
  "quiz": { "slug": "world-capitals", "title": "World Capitals",
            "cover": { "emoji": "🗺️", "color": "#0EA5E9", "image_url": "" },
            "category": { "slug": "geography", "name": "Geography", "emoji": "🌍", "color": "#0EA5E9" } },
  "question_count": 10, "question_number": 2, "score": 832, "correct_count": 1,
  "started_at": "2026-10-03T12:00:00.000Z", "finished_at": null,
  "server_time": "2026-10-03T12:00:09.412Z",
  "question": {
    "number": 2, "type": "multiple_choice", "text": "What is the capital of Canada?",
    "image_url": "", "time_limit_seconds": 20, "points": 1000,
    "options": [{ "id": "…", "text": "Ottawa" }, { "id": "…", "text": "Vancouver" }],
    "started_at": "2026-10-03T12:00:09.400Z", "ends_at": "2026-10-03T12:00:29.400Z"
  },
  "result": null,
  "summary": null
}
```

- `seq` grows with every change; a client keeps the state with the highest `seq` (responses can
  arrive out of order).
- `server_time` lets clients estimate their clock offset; countdowns use
  `ends_at − (device time + offset)`. The device clock is never the authority.
- `question_ended` adds `result`: `{outcome: "correct" | "wrong" | "timeout", selected_option,
  correct_option, points, explanation}`. Correct answers and explanations appear only here.
- `abandoned` (the player quit) and `cancelled` (the quiz was removed while the game was running) have no `question`, `result` or `summary`; every action answers `game_over`.
- `finished` has `question: null` and `summary`: `{score, correct_count, question_count,
  duration_seconds, questions: [{number, text, options, outcome, selected_option,
  correct_option, points, explanation}]}`.
- Scoring (classic): a correct answer earns `round(points × (0.5 + 0.5 × time left / time
  limit))`, i.e. 50–100 % of the question's points, measured on the server.

History item: `{id, mode, quiz, score, correct_count, question_count, finished_at}`.

### Live rooms

A host opens a room for a quiz and gets a 6-digit code; others join with the code (no account
needed), wait in the lobby, and the host starts. The server then runs the questions on its own
deadlines (Phase 5). Seats and commands go over REST; live updates come over the game socket.

| Method & path | Who | Body | Response |
| --- | --- | --- | --- |
| `POST live/` | anyone (access token when signed in) | `{quiz: "<slug>", nickname?, avatar?, plays?}` | 201 `{player_token, game: GameState}` — the caller is the host |
| `POST join/` | anyone | `{code: "123456", nickname?, avatar?}` | 201 `{player_token, game: GameState}` |
| `POST <id>/start/` | the host | — | `GameState` (`countdown`) |
| `POST <id>/answers/` | a player who plays | `{question: <number>, option: "<option id>"}` | `GameState` (own choice locked; `question_ended` if it was the last answer) |
| `POST <id>/next/` | the host | `{after: <number>, phase: "question_ended" \| "leaderboard"}` | `GameState` — ends that phase now; repeating it changes nothing |
| `POST <id>/leave/` | a player | — | `GameState` (`me.left: true`; `abandoned` when the host leaves) |
| `GET <id>/` | a player | — | `GameState` |

- `nickname`: 1–30 characters after trimming (the display-name rules); guests must send one,
  signed-in players default to their profile name. `avatar`: a preset key; default the
  profile's (signed in) or a random one. Names are unique per room, ignoring case.
- `plays: false` (default `true`): a shared screen hosts (the web host page). It is not a
  player: not in `players`, not counted for the minimum or the 20 places, can't answer
  (`not_a_player`), gets no `result`/`summary`; its nickname defaults to `Host`.
- Only modes with live play can be hosted (`not_live_playable` otherwise; quiz details show
  `is_live_playable`, and `GET /api/quizzes/?live=true` lists them).
- Codes are random and unique among open rooms (`lobby` … `leaderboard`); spaces are
  ignored (`"483 921"` works). Joining is possible only in the `lobby`; a lobby nobody started
  within 12 hours is closed when someone tries to join it.
- A room holds up to 20 players. Starting needs at least `room.min_players` players present
  (2, or the mode's minimum when higher). Start is idempotent during the countdown.
- **The cycle** (all on the server clock, `phase_ends_at` tells when the room moves on):
  `countdown` 3 s → `question_active` (the question's time limit; starts when the server opens
  it, so everyone gets the full time) → `question_ended` (reveal, 6 s) → `leaderboard` (5 s) →
  next question … ; after the reveal of the last question → `finished`. Nobody has to press
  anything; the host may end the reveal or the leaderboard early with `next/`.
- **Answers**: one per player and question, judged on the server until `ends_at` + 750 ms;
  points as in solo games (speed-weighted). A question ends early once every *connected* player
  has answered — nobody waits for a player who is offline or left.
- Leaving is final for that seat. The host leaving closes the room for everyone (`abandoned`).
  A host who only disconnects doesn't stop the game; it carries on by itself.
- A finished live game counts as a play of the quiz and appears in the history of signed-in
  players (history items add `kind` and `scored`).
- **Opinion games** (This or That, Would You Rather; `scored: false`): any option counts, no points, no
  leaderboard (reveal → next question); `result.outcome` is `voted`; the reveal adds each
  option's `voters` and the `majority_option`; at the end `group_results` and `my_results`
  replace `standings` and `summary` (shapes in
  [realtime-protocol.md](realtime-protocol.md#play-payload-in-gamestate_sync)).
- `abandon/` is solo only (`not_allowed_in_this_game` in a room — players leave instead);
  `start/` and `leave/` answer it in a solo game.

`GameState` of a live room adds (solo games: `room: null`, `players: []`):

```json
{
  "kind": "live", "state": "lobby", "seq": 4, "phase_ends_at": null,
  "room": { "code": "483921", "max_players": 20, "min_players": 2,
            "host": { "id": "…", "nickname": "Naz", "avatar": { … }, "is_host": true,
                      "online": true, "plays": true } },
  "players": [
    { "id": "…", "nickname": "Naz", "avatar": { "key": "owl", "emoji": "🦉", "color": "#78716C" },
      "is_host": true, "online": true },
    { "id": "…", "nickname": "Ali", "avatar": { "key": "fox", "emoji": "🦊", "color": "#F97316" },
      "is_host": false, "online": false }
  ],
  "me": { "id": "…", "is_host": false, "plays": true, "left": false },
  "reveal": null, "standings": null
}
```

`players` lists the players still in the room in joining order (a screen host is only in
`room.host`); `online` means one of their sockets sent a heartbeat in the last 45 s.

During play (the same objects arrive over the socket — see
[realtime-protocol.md](realtime-protocol.md#play-payload-in-gamestate_sync)):

- `question` adds `selected_option` (only the caller's own choice), `answered_count` and
  `player_count` — never what others chose before the end.
- `question_ended` adds `reveal: {correct_option, explanation, distribution: [{option_id,
  count}]}` and the caller's `result`.
- `leaderboard` and `finished` add `standings: [{id, nickname, avatar, score, delta, rank}]`
  (players still in the room; `delta` = points of the last question; equal scores share a
  rank). `finished` adds the caller's `summary` (timed from the first question).

| Code | Status | When |
| --- | --- | --- |
| `invalid_room_code` (field `code`) | 400 | not 6 digits |
| `required` (field `nickname`) | 400 | a guest sent no name |
| `display_name_blank`, `display_name_too_long` (field `nickname`) | 400 | empty or over 30 characters |
| `room_not_found` | 404 | no open room uses this code (or its lobby expired) |
| `game_already_started` | 409 | joining or starting after the lobby |
| `room_full` | 409 | 20 players already |
| `nickname_taken` | 409 | someone in the room uses this name |
| `not_live_playable` | 400 | hosting a quiz whose mode has no live play yet |
| `not_host` | 403 | `start` or `next` by someone other than the host |
| `not_enough_players` | 409 | `start` with fewer than `room.min_players` |
| `not_a_player` | 403 | answering as a screen host or after leaving |
| `not_current_question`, `already_answered`, `too_late`, `invalid_option` | 409/400 | as in solo games |
| `required` (field `phase`) | 400 | `next` in a room without `phase` |
| `not_allowed_in_this_game` | 409 | `abandon` in a room, or a room action in a solo game |
| `game_over` | 409 | the room was closed or finished |

Rate limit: `join/` 20/min per client (`THROTTLE_GAME_JOIN`; also slows down guessing codes),
`live/` shares the start limit.

## Token lifecycle

```
login/register ──▶ access (JWT, 15 min) + refresh (opaque, 30 days, single use)
      │
      ├─ API call with access ──▶ 401 token_expired ──▶ POST refresh/ ──▶ new pair; old refresh revoked ("rotated")
      │                                                       │
      │                       old refresh presented again ────┘──▶ 401 token_revoked + WHOLE session revoked ("reuse_detected")
      ├─ POST logout/ ──▶ session revoked ("logout")
      └─ password reset ──▶ every session of the user revoked ("password_changed")
```

- Access tokens are HS256 JWTs (`iss=hangster`, `sub`=user id, `sid`=session id, `typ=access`)
  signed with `JWT_SIGNING_KEY` (separate from `DJANGO_SECRET_KEY`). They are not revocable
  and therefore short-lived.
- Refresh tokens are random strings; the database stores only their SHA-256 hash. Each sign-in
  starts a token *family* (one device/session). Admins can revoke sessions in Django admin.
- Clients must refresh **single-flight** (one request even if several calls get 401 at once),
  otherwise a legitimate second refresh looks like reuse and signs the device out.
- Lifetimes: `JWT_ACCESS_TOKEN_LIFETIME_SECONDS` (default 900), `JWT_REFRESH_TOKEN_LIFETIME_DAYS`
  (default 30, sliding: each refresh extends it).

## Health (not DRF)

`GET /api/health/` and `GET /api/health/live/` — see [architecture.md](architecture.md#health-checks).
