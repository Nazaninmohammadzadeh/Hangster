# Game engine — design

Status: the [game mode registry](#game-mode-registry) (Phase 2) and the
[solo engine](#solo-games-phase-3) (Phase 3) are implemented; live rooms follow in Phases 4–5.
This document turns master plan §5–12 and §52–54 into concrete rules so every mode shares one
engine.

## Principles

1. **Server-authoritative.** The backend owns state, timing, validation and scoring. Clients
   render state and send intents (`answer.submit`), never results.
2. **Time from the server clock only.** Each question stores `started_at` / `ends_at` (UTC).
   An answer is valid iff it is received at or before `ends_at`. Clients render
   `ends_at − (device_now + offset)`, with the offset estimated over the WebSocket.
3. **Durable truth in PostgreSQL, fan-out through Redis.** Every state transition is committed
   to the database first, then broadcast via the channel layer. A process restart or a
   reconnecting client can always rebuild the current state from the database.
4. **No `setTimeout` as truth.** Deadlines are data. A scheduler closes questions when their
   deadline passes, and every read path re-checks deadlines, so a missed timer can delay a
   broadcast but never accept a late answer.
5. **One engine, many modes.** Modes plug in through a small interface; the lifecycle,
   timing, persistence and broadcasting are shared.

## Solo games (Phase 3)

Implemented in `backend/apps/games` and served over REST ([api.md](api.md#games--apigames)):
a solo game needs no fan-out, so WebSockets would add nothing yet. The pieces are the ones live
rooms will use:

| Piece | Where | Notes |
| --- | --- | --- |
| Models | `GameSession`, `GamePlayer`, `GameQuestion`, `PlayerAnswer` | `GameQuestion.content` is a copy of the catalog question (with answers) taken at start |
| Mode engines | `engines.py` | `question_view` (no answers), `check_answer`, `score`, `reveal`; `ClassicQuizEngine` serves `classic_quiz` and `true_false` |
| Lifecycle | `services.py` | `start_solo_game`, `submit_answer`, `advance`, `abandon`, `refresh_session` |
| Credentials | `auth.py` | player token (`Authorization: Player …`, SHA-256 stored) or the owner's account |

Solo state machine (a subset of the live one below):

```
start ─▶ QUESTION_ACTIVE ──answer / deadline──▶ QUESTION_ENDED ──next──▶ QUESTION_ACTIVE …
                                                     │ last question
                                                     ▼
                       (quit at any time) ─▶ ABANDONED     FINISHED
               (quiz archived meanwhile) ─▶ CANCELLED
```

- Every transition locks the session row (`select_for_update`), checks the state, writes the
  new one and increments `seq`.
- Deadlines are data: an answer is accepted until `ends_at` + 750 ms (network grace). Any
  request that touches a game after that closes the open question as a timeout before doing
  anything else, so a question can't stay open because a client disappeared, and no timer or
  background job is needed.
- One answer per player and question is guaranteed by a unique constraint; a concurrent
  duplicate becomes `already_answered`.
- `next {after: n}` advances only from question `n`: retries are harmless.
- Finishing increments the quiz's `play_count` (abandoned games don't).
- Removing a quiz (admin *Archive*, or status taken back from published) sends the catalog signal `quizzes_removed`; games ends that quiz's unfinished sessions as `CANCELLED` in the same transaction. Finished games stay in the history.
- The mobile client renders `ends_at` with an estimated server-clock offset; when its countdown
  reaches zero it locks the options and asks the server, which decides.

## Session state machine

```
LOBBY ──start (host, ≥ min players)──▶ COUNTDOWN ──▶ QUESTION_ACTIVE ──deadline or all answered──▶ QUESTION_ENDED
  ▲                                                        ▲                                            │
  │                                                        └────────────── next (host/auto) ── LEADERBOARD ◀┘
  └─ (players join/leave)                                                         │ last question
                                                                                  ▼
                                                                              FINISHED
```

| State             | Allowed commands                         | Leaves when                          |
| ----------------- | ---------------------------------------- | ------------------------------------ |
| `LOBBY`           | join, leave, start (host); kick later    | host starts, host leaves (→ `ABANDONED`) |
| `COUNTDOWN`       | leave; start again is a no-op            | countdown deadline (Phase 5; until then the room stays here) |
| `QUESTION_ACTIVE` | answer (once per player), leave          | `ends_at` passed or everyone answered|
| `QUESTION_ENDED`  | —                                        | results computed (immediate)         |
| `LEADERBOARD`     | next (host) / auto-advance               | host or auto-advance deadline        |
| `FINISHED`        | —                                        | terminal; room code released         |

Transitions are performed by one service function that locks the session row
(`SELECT … FOR UPDATE`), validates the current state, writes the new state and increments the
session `seq`. Invalid transitions raise and change nothing.

Terminal states: `FINISHED`, `ABANDONED` (the solo player quit, or the room's host left) and
`CANCELLED` (the quiz was removed while the game ran).

## Rooms (implemented in Phase 4)

`backend/apps/games/rooms.py`; HTTP endpoints in [api.md](api.md#live-rooms), socket in
[realtime-protocol.md](realtime-protocol.md).

- A live room is a `GameSession` with `kind = live`: the quiz's questions are copied in when the
  room opens (as for solo games), the host is a `GamePlayer` with `is_host`.
- 6-digit numeric code from `secrets`, unique among *open* live rooms (partial unique
  constraint over `lobby`, `countdown`, `question_active`, `question_ended`; up to 10 retries
  on collision). The code is released when the room ends, so it can be reused later.
- Up to 20 players; at least 2 to start (or the mode's `min_players` when higher). Joining only
  in the lobby; names unique per room ignoring case.
- A lobby nobody started within 12 hours is closed lazily, when someone tries to join it.
- Every change (join, leave, start, presence) locks the session row, bumps `seq` and — after
  the commit — notifies the room's channel group; each socket then sends its player the full
  state (`game.state_sync`).
- Presence: `GamePlayer.connections` counts the player's authenticated sockets (one per
  device); `online` = `connections > 0`. Each socket that opens or closes updates it atomically
  and bumps `seq`.
- Host leaving (the *Leave room* action) closes the room for everyone (`ABANDONED`). A host who
  only disconnects (background, network loss) stays host and appears offline; the room waits.
  A reconnect grace period and host transfer come with live questions (Phase 5+).

## Game mode registry

Implemented in `backend/apps/quizzes/modes.py` (Phase 2). Every mode and question-type string
comes from two enums, and each mode's content rules live in `MODE_RULES`:

| Mode | Question types (options) | Answers | Solo | Min players | Default time / points |
| --- | --- | --- | --- | --- | --- |
| `classic_quiz` | `multiple_choice` (2–4), `true_false` (2) | exactly one correct | yes | 1 | 20 s / 1000 |
| `true_false` | `true_false` (2) | exactly one correct | yes | 1 | 15 s / 1000 |
| `this_or_that` | `this_or_that` (2) | opinion (no correct option) | no | 2 | 10 s / 0 |
| `would_you_rather` | `would_you_rather` (2) | opinion | no | 2 | 15 s / 0 |
| `most_likely_to` | `most_likely_to` (0 — players are the options at runtime) | opinion | no | 3 | 15 s / 0 |
| `who_knows_me` | `multiple_choice` (2–4) | the target player's answer, chosen at runtime | no | 2 | 20 s / 1000 |
| `couple_match` | `multiple_choice` (2–4) | the partner's answer, chosen at runtime | no | 2 | 20 s / 0 |

All modes: 3–50 questions, time limits 5–120 s, points ≤ 2000. `open_text` and
`player_selection` question types are reserved; no mode accepts them yet. Publish validation
(`apps/quizzes/validation.py`) enforces these rules for seed content and user quizzes alike;
the engine's mode classes (below) will read the same registry.

## Mode interface

```python
class GameMode(Protocol):
    key: GameModeKey                       # registry enum, e.g. CLASSIC_QUIZ

    def validate_configuration(self, config: ModeConfig, players: list[Player]) -> None: ...
    def initialize_game(self, session: GameSession) -> None: ...
    def build_question_payload(self, question: GameQuestion, player: Player) -> dict: ...
    def validate_answer(self, question: GameQuestion, player: Player, answer: dict) -> ValidAnswer: ...
    def score_answer(self, question: GameQuestion, answer: PlayerAnswer) -> int: ...
    def finish_question(self, question: GameQuestion) -> QuestionResult: ...
    def produce_results(self, session: GameSession) -> GameResult: ...
```

Modes are registered in a single registry keyed by an enum — no free-form strings:

| Key                 | Phase | Correct answer? | Result shape                         |
| ------------------- | ----- | --------------- | ------------------------------------ |
| `CLASSIC_QUIZ`      | 3–5   | yes             | correct option, points, leaderboard  |
| `TRUE_FALSE`        | 5     | yes             | as classic                           |
| `THIS_OR_THAT`      | 6     | no              | vote distribution (%)                |
| `WOULD_YOU_RATHER`  | 7     | no              | vote distribution (%)                |
| `MOST_LIKELY_TO`    | 8     | no              | votes per player (optionally anonymous) |
| `WHO_KNOWS_ME`      | 9     | target's answer | matches with target, points          |
| `COUPLE_MATCH`      | 10    | partner's answer| match rate per pair                  |

The frontend renders by `mode` + `mode_config` received from the backend; it contains no
scoring rules.

## Scoring (classic quiz — implemented in Phase 3)

`points = correct × round_half_up(base_points × (0.5 + 0.5 × remaining_fraction))`, where
`remaining_fraction = 1 − elapsed / time_limit`, clamped to 0…1, and `elapsed` is measured on the
server from the question's `started_at` to receiving the answer. So a correct answer earns
50–100 % of the question's points (1000 by default); answers inside the network grace earn the
50 % minimum. Base points come from each question; social modes score 0 or use their own rule
(e.g. Who Knows Me: fixed points per correct guess).

## Answer validation (every mode)

1. Player belongs to the session and is connected with a valid credential.
2. Session is `QUESTION_ACTIVE` and `question_id` is the current question.
3. Server receipt time ≤ `ends_at`.
4. Player has not answered this question (DB unique constraint `(question, player)` — the
   constraint, not a read-then-write check, guarantees no duplicates under concurrency).
5. Mode-specific validation (option belongs to question, voted player is in the session, …).
6. Persist, then score, then broadcast what the mode allows (no answer contents before the end).

## Reconnect

Client reconnects to `/ws/games/<id>/`, sends `game.auth` with its player token → server replies
`game.state_sync` built from the database (the same object as `GET /api/games/<id>/`: state,
room, players, current question with `ends_at`, own result, `seq`). Clients replace their state
with it; anything with a lower `seq` than what they hold is ignored. Implemented for the lobby
in Phase 4 (mobile and web clients reconnect with backoff 1–10 s and a 20 s heartbeat).
