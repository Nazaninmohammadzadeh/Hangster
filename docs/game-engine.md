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

Live rooms (solo games skip the lobby, countdown and leaderboard and move on with `next`):

```
LOBBY ──start (host, ≥ min players)──▶ COUNTDOWN ─3 s─▶ QUESTION_ACTIVE ──deadline, or every connected player answered──▶ QUESTION_ENDED
  ▲                                                          ▲                                                        │ reveal 6 s
  └─ players join/leave                                      └──────────── 5 s ──── LEADERBOARD ◀──── not the last ───┤
                                                                                                                      │ last question
                                                                                                                      ▼
                                                                                                                  FINISHED
```

| State             | Allowed commands                         | Leaves when                          |
| ----------------- | ---------------------------------------- | ------------------------------------ |
| `LOBBY`           | join, leave, start (host); kick later    | host starts, host leaves (→ `ABANDONED`) |
| `COUNTDOWN`       | leave; start again is a no-op            | `phase_ends_at` (3 s)                 |
| `QUESTION_ACTIVE` | answer (once per player), leave          | `ends_at` + 750 ms grace, or every connected player answered |
| `QUESTION_ENDED`  | leave; next (host) ends it early         | `phase_ends_at` (reveal, 6 s)         |
| `LEADERBOARD`     | leave; next (host) ends it early         | `phase_ends_at` (5 s)                 |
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
  constraint over `lobby` … `leaderboard`; up to 10 retries on collision). The code is
  released when the room ends, so it can be reused later.
- Up to 20 players; at least 2 to start (or the mode's `min_players` when higher). Joining only
  in the lobby; names unique per room ignoring case. Only modes with live play
  (`live_playable` in the registry) can be hosted.
- The host usually plays (phone). A shared screen (web host page) hosts with `plays = false`:
  it runs the game but is not a player.
- A lobby nobody started within 12 hours is closed lazily, when someone tries to join it.
- Every change (join, leave, start, presence) locks the session row, bumps `seq` and — after
  the commit — notifies the room's channel group; each socket then sends its player the full
  state (`game.state_sync`).
- Presence (`apps/games/presence.py`): one `GameConnection` row per authenticated socket,
  refreshed by every `game.ping` (clients ping every 20 s); a player is online while one row is
  fresher than 45 s. Closing a socket deletes its row at once; a socket that died without
  closing (network loss, server restart) expires and the next heartbeat in the room tells
  everyone. Each presence change bumps `seq`.
- Host leaving (the *Leave room* / *Close room* action) closes the room for everyone
  (`ABANDONED`). A host who only disconnects stays host and appears offline: in the lobby the
  room waits for them (players see a notice and may leave); once started, the game runs on by
  itself and the host can come back at any time (ADR-0036). Host transfer is not needed for
  that and is left for later.

## Live play (implemented in Phase 5)

`backend/apps/games/live.py`. The same engine as solo games judges and scores answers
(`services.record_answer`); live play adds the room cycle:

- **Deadlines are data.** Each phase ends at `GameSession.phase_ends_at` (countdown, reveal,
  leaderboard) or at the open question's `ends_at` + 750 ms answer grace. `advance_due`
  performs every transition whose deadline has passed, under the session row lock; it is
  called by every request (`GET`, answer, next) and every socket that authenticates, so a
  room catches up even after everyone was offline.
- **On time without a scheduler.** Each connected socket's consumer wakes up just after the
  room's next deadline (from the state it just sent) and calls `advance_due`. The first one
  moves the room on; the others find nothing due. A timer that fires late or twice changes
  nothing — the database decides. No Celery/cron process is needed.
- **Each new phase starts at "now"**, so a question opened late (e.g. a room nobody watched)
  still gives everyone its full time.
- **Ending a question early**: once every connected player who plays has answered (players
  offline or gone are not waited for). Checked on each answer, when someone leaves and when a
  socket closes.
- **Host skip**: `next {after, phase}` ends the reveal or leaderboard of that question now;
  repeating it is harmless (it only acts in that exact phase).
- **Finishing** after the last reveal: `finished_at`, `play_count + 1` (completed games only),
  standings, history for signed-in players.
- **Per-player views**: while a question is open each player sees only their own choice and
  the answered count; after it: the right answer, own points, the answer distribution; then
  standings with ranks and the last question's points.

## Game mode registry

Implemented in `backend/apps/quizzes/modes.py` (Phase 2). Every mode and question-type string
comes from two enums, and each mode's content rules live in `MODE_RULES`:

| Mode | Question types (options) | Answers | Solo | Live | Min players | Default time / points |
| --- | --- | --- | --- | --- | --- | --- |
| `classic_quiz` | `multiple_choice` (2–4), `true_false` (2) | exactly one correct | yes | yes (P5) | 1 | 20 s / 1000 |
| `true_false` | `true_false` (2) | exactly one correct | yes | yes (P5) | 1 | 15 s / 1000 |
| `this_or_that` | `this_or_that` (2) | opinion (no correct option) | no | yes (P6) | 2 | 10 s / 0 |
| `would_you_rather` | `would_you_rather` (2) | opinion | no | yes (P7) | 2 | 15 s / 0 |
| `most_likely_to` | `most_likely_to` (0 — players are the options at runtime) | opinion | no | P8 | 3 | 15 s / 0 |
| `who_knows_me` | `multiple_choice` (2–4) | the target player's answer, chosen at runtime | no | P9 | 2 | 20 s / 1000 |
| `couple_match` | `multiple_choice` (2–4) | the partner's answer, chosen at runtime | no | P10 | 2 | 20 s / 0 |

`live_playable` in the registry switches a mode on for live rooms once its engine exists; the
quiz API exposes it (`is_live_playable`, `?live=true`), so clients never list modes.

All modes: 3–50 questions, time limits 5–120 s, points ≤ 2000. `open_text` and
`player_selection` question types are reserved; no mode accepts them yet. Publish validation
(`apps/quizzes/validation.py`) enforces these rules for seed content and user quizzes alike;
the engine's mode classes (below) will read the same registry.

## Mode interface

Implemented (`backend/apps/games/engines.py`): each mode has an engine; the lifecycle, timing,
persistence and per-player views are shared (`services.py`, `live.py`, `serializers.py`).

```python
class ModeEngine(Protocol):
    scored: bool  # points + leaderboard; False: votes, who chose what, group results

    def question_view(self, content) -> dict: ...      # what players see (never the answer)
    def check_answer(self, content, option_id) -> bool | None: ...  # None = opinion
    def score(self, content, is_correct, elapsed_ms) -> int: ...
    def reveal(self, content) -> dict: ...             # what everyone sees after the end
```

| Engine | Modes | Notes |
| --- | --- | --- |
| `ClassicQuizEngine` | classic quiz, true/false | one correct option, speed-weighted points |
| `OpinionEngine` | This or That (Phase 6), Would You Rather (Phase 7) | any option counts, 0 points, no correct option |

The original sketch, kept for the modes still to come:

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

The frontend renders by `scored`, `mode` and `question.type` received from the backend; it
contains no scoring rules.

## Opinion games (This or That — Phase 6, Would You Rather — Phase 7)

- Same room cycle without the leaderboard: countdown → question (10 s) → reveal (6 s) → next
  question … → finished. The host may end a reveal early.
- A vote is an answer with `is_correct = null` and 0 points; one per player, before the
  deadline, as for every mode. The question ends once every connected player voted.
- Reveal: per option `count`, `percent` (whole numbers adding up to 100, largest remainder),
  `voters` (who chose it — the point of the game) and the `majority_option` (null on a tie).
  Nothing is revealed while the question is open.
- End: `group_results` — every question's split, the most united question (highest winning
  share, at least 2 votes), the most divided one (lowest winning share), the pair of players
  who agreed most often (share, then count); `my_results` — votes cast, times with the
  majority, best match. Completed games count as plays and appear in the history
  (`scored: false`).
- Would You Rather differs only in content: a long dilemma with two short answers and 15 s per
  question. Clients show long questions a size smaller and lead the reveal with the room's
  choice in the mode's words (*The room would rather: Fly* / *The room picked: Pizza*).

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
with it; anything with a lower `seq` than what they hold is ignored. A player's choice for the
open question is part of that state (`question.selected_option`), so a reconnecting phone shows
its answer locked. Mobile and web clients reconnect with backoff 1–10 s and a 20 s heartbeat.
