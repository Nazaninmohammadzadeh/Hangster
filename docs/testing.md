# Testing

Automated tests prove logic; **manual device tests prove the product**. A phase closes only
when both pass (master plan §69). Manual tests live in
[`manual-test-checklist.md`](manual-test-checklist.md).

## Automated suites

| Suite   | Tools                                   | Command (in the directory)        | Needs                       |
| ------- | --------------------------------------- | --------------------------------- | --------------------------- |
| Backend | pytest, pytest-django, pytest-asyncio, Channels `WebsocketCommunicator` | `uv run pytest` (`backend/`) | `docker compose up -d` |
| Backend lint | Ruff (lint + format)               | `uv run ruff check .` / `uv run ruff format --check .` | — |
| Mobile  | Jest (jest-expo) + React Native Testing Library 14 | `npm test` (`apps/mobile/`) | — |
| Mobile static | ESLint (eslint-config-expo) + Prettier, TypeScript, expo-doctor | `npm run lint`, `npm run typecheck`, `npm run doctor` | — |
| Web e2e | Playwright (desktop + Pixel 7 Chromium) | `npm run test:e2e` (`apps/web/`)  | `npm run test:e2e:install` once |
| Web static | ESLint (next) + Prettier, TypeScript, `next build` | `npm run lint`, `npm run typecheck`, `npm run build` | — |

### Backend

- Runs against the real PostgreSQL from Docker (pytest-django creates `test_hangster`), so
  queries behave as in production. The channel layer is in-memory for isolated WebSocket tests;
  Redis itself is exercised by the health tests.
- Failure paths use real failures (closed ports), not mocked clients, wherever practical.
- WebSocket consumers are tested with `channels.testing.WebsocketCommunicator`, including origin
  validation and malformed input.
- Infrastructure resilience is tested against the real Redis: the channel layer's connections
  are dropped with `CLIENT KILL` (simulating a restart/failover) and must recover, and an idle
  consumer must survive its blocking receive (ADR-0032).
- Game socket tests (Phase 4) use `transaction=True` database tests, because room changes are
  announced with `transaction.on_commit`; database calls from async tests go through
  `database_sync_to_async`.
- Game logic (Phase 3+) must be testable without any client: drive services and consumers
  directly, including timing (inject the clock) and concurrency (duplicate answers).

### Mobile

- Pure logic (URL resolution, status mapping, clock offset) is unit tested.
- Network code is tested with an injected fake `fetch` / fake socket.
- Components are tested through what users perceive: text, accessibility labels and roles, and
  `userEvent` presses — not implementation details.
- Multiplayer realism is **not** simulated in Jest; that is what device tests are for.

### Web

- Playwright runs against a production build on port 3100 (no clash with `next dev` on 3000).
- The backend is mocked per test with `page.route` and `page.routeWebSocket`; real-backend
  behaviour is covered by manual tests.
- Every page is checked on desktop and a mobile viewport (no horizontal overflow).

## Current results (Phase 7, 2026-10-14)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 297 passed (Phase 6: 290) — every opinion-game test now runs for This or That and Would You Rather; the live quiz filter includes Would You Rather and still excludes Most Likely To |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 161 passed (29 suites; Phase 6: 160) — new: Would You Rather on the same screens with *The room would rather: …* and a long question; *The room picked: …* for This or That |
| Mobile ESLint / Prettier / tsc | clean / clean / clean       |
| Mobile `expo export -p android` | bundle built (Hermes, 4.2 MB) |
| Web ESLint / tsc / Playwright | clean / clean / 44 passed (Phase 6: 42) — new: Would You Rather in its own words, the room's choice line |

Also verified against the real running stack: *Would You Rather: Party Edition* hosted on the web
host screen with two scripted players — the long dilemma in full, a 50% / 50% split with both
voters (no "would rather" line on a tie, as intended), *Next question* without a leaderboard,
the next question with its 15-second bar and *0 of 2 voted*.

### Phase 6 results (2026-10-11)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 290 passed (Phase 5: 282) — new: This or That votes have no right answer and no points, nothing revealed before the end, the split with percentages and voters plus the majority, no majority on a tie, no leaderboard between questions (host skip goes to the next question), group results (most united/divided, most alike pair, own majority count and best match), a screen host sees group results only, history marks vote games unscored, percentages always add up to 100 |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 160 passed (29 suites; Phase 5: 154) — new: voting on choice cards without a score, the split with voters, majority/minority/tie/no-vote messages, group results |
| Mobile ESLint / Prettier / tsc | clean / clean / clean       |
| Mobile `expo export -p android` | bundle built (Hermes, 4.2 MB: Reanimated is now used) |
| Web ESLint / tsc / Playwright | clean / clean / 42 passed (Phase 5: 38) — new: a browser player votes, sees the split and the group results; the shared screen shows the choices, the split with voters (nothing personal), Enter skips, group results |

Also verified against the real running stack: a 10-question *This or That: Food Fight* game
hosted on the web host screen with two scripted players and the mobile app (Expo web preview)
as a third — choice cards, *You're with the majority 👍* with 67% / 33% and the voters' avatars
on phone and screen, *Next question* without a leaderboard, questions running to the deadline
when the phone didn't vote, and the group results on both (most united: Burger 67%, most
divided shown with both sides after a fix, most alike pair, best match).

### Phase 5 results (2026-10-11)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 282 passed (Phase 4: 260) — new: live play on the frozen clock (first question opens when the countdown ends with the full time, speed scoring on the server, others see only the answered count, the question ends once every connected player answered, nobody waits for an offline player, timeout after the grace, late/duplicate/foreign/wrong-question answers refused, reveal → leaderboard → next question, shared ranks, host skip incl. idempotency and `not_host`, finishing with standings/summary/play count, screen host can't answer and isn't waited for, a player who left can't answer and isn't waited for, the host leaving ends the game, finished live games in the history); sockets in real time (a whole game moved on only by server deadlines, the room carries on without the host, a room nobody watched catches up when a socket returns, a socket that went silent expires and comes back with its next ping, a failed sync closes with 1011, a crashed consumer still removes its socket); quiz list `live=true`, `is_live_playable`, hosting refuses modes without live play; screen hosts |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 154 passed (28 suites; Phase 4: 145) — new: answering once with the answered count, a remembered choice after reconnect, an unsent answer never shown as counted, reveal with points and distribution, host skip, time's up with the right answer for a non-host, standings between questions, final results (place and winner), lobby notices for a screen host and an offline host, "Play with friends" only for live-playable modes |
| Mobile ESLint / Prettier / tsc | clean / clean / clean       |
| Mobile `expo export -p android` | bundle built (Hermes)      |
| Web ESLint / tsc / Playwright | clean / clean / 38 passed (Phase 4: 30) — new: a browser player answers, sees the reveal, leaderboard and final standings; a remembered choice after reload; the host page lists live quizzes, hosts on the screen (`plays: false`), starts with Space, shows the question without marking answers, reveal, Enter skips (`{after, phase}`), Esc closes; host page fits small screens |

Also verified against the real running stack (Daphne + Redis + PostgreSQL):

- a scripted 10-question game (screen host, two players with sockets): every phase in order,
  ended by deadlines (countdown 3.2 s after start, a skipped question timed out at 20.8 s,
  reveal 6 s, leaderboard 5 s), final standings, sockets closed with 4410. A first run without
  client pings showed presence expiring after 45 s as designed;
- the web host screen in the browser with two scripted players: lobby with presence, Space to
  start, question with the answered count, reveal with the distribution, Enter ending the
  reveal early (server timestamps: 6.9 s instead of 11.2 s to the next question), a reload
  coming back to the same room mid-game, final standings;
- the mobile app (Expo web preview) as a player in a browser-hosted room: question, answer,
  *Correct! +734 points*, distribution, a question running to its deadline while the phone
  hadn't answered, leaderboard, next question by itself.

### Phase 4 results (2026-10-09)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 260 passed (Phase 3: 226) — new: hosting as guest/account, every mode can be hosted, unique codes among open rooms, joining with a code, wrong codes, names unique ignoring case, full and started rooms, a forgotten lobby closes, join rate limit, host-only start with minimum players, leaving, host leaving closes the room, solo actions refused in rooms, archiving a quiz closes its rooms; game socket: auth then state sync with presence, everyone sees players come and go, start reaches every player, closing the room ends every socket (4410), a player who left is shown out (4403), unauthenticated (4401) and unknown games (4404), auth timeout, ping/pong and protocol errors, a crashed socket still takes its player offline; channel layer: an idle consumer keeps waiting past the blocking receive (redis-py 8 timeout regression) |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 145 passed (27 suites; Phase 3: 124) — new: game socket (auth first, every state handed over, reconnect with backoff, heartbeat drops a silent connection, clean close), lobby (code, players and presence, start enabled with enough players, countdown, *started*, guest waits and shares, reconnecting notice, host closes with confirmation, players told the host closed the room), join (validation before the request, join and open the room, refusal reasons, signed-in profile prefill), host (open a room and go to its lobby) |
| Mobile ESLint / Prettier / tsc | clean / clean / clean       |
| Mobile `expo export -p android` | bundle built (Hermes)      |
| Web ESLint / tsc / Playwright | clean / clean / 30 passed (Phase 3: 20) — new: join validation, refusal reason, join then follow the lobby live until the game starts (mocked socket), room page needs this tab's seat, join page fits small screens |

Also verified against the real running stack (backend on :8000, Redis, PostgreSQL): a host
socket from a script and a browser tab joined through `/join` — both online, the start reached
the tab as a countdown and *The game has started!*, both sockets stayed open for more than 70 s
(the redis-py 8 timeout bug closed them after ~20 s before ADR-0032), and the host leaving
showed *The host closed the room.* in the tab. Phone-to-phone behaviour is the manual gate.

### Phase 3 results (2026-10-03)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 226 passed (Phase 2: 186) — new: speed scoring and rounding, answers hidden until a question ends, guest and account starts, solo-playable and published-only rules, rate limit, snapshot isolation from quiz edits, correct/wrong/duplicate/invalid/late answers, network grace, lazy timeout on read, idempotent next, whole game with summary and play count, Trending after a finished game, quitting, 404 for foreign games and tokens, history, admin, query bound for state reads |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 124 passed (24 suites; Phase 2: 93) — new: server clock estimation, games API credentials, active game storage (incl. a load/start race), play screen (answer → result → next, wrong answer, time up with server verdict, retry after a network error, too-late answer, summary and play again, quit, history game via account, unavailable game), quiz page start/error, Games tab (guest, history, empty, continue), no retry after a timeout, content kept when a refresh fails |
| Mobile ESLint / Prettier / tsc | clean / clean / clean       |
| Mobile `expo export -p android` | bundle built (Hermes)      |
| Web ESLint / tsc / Playwright | clean / clean / 20 passed (no web changes in Phase 3) |

Also verified by hand against the running stack in the Expo web preview (as a guest): a whole
World Capitals game — correct answers with speed points (+832, +962…), a question left to run
out (*Time's up!*, then the server's answer and explanation), wrong answers marked, the final
summary (3,733 points, 4 of 10 correct, 1:12, every answer reviewed), *Done*, a second game left
via back navigation and continued from Home after its question had expired (server timeout),
and Trending showing World Capitals afterwards. Live API: guest start, answer, next, quit,
party mode refused with `not_solo_playable`.

## Device and network matrix

Minimum for every phase (master plan §47–49):

| Device                         | Role in multiplayer tests       |
| ------------------------------ | ------------------------------- |
| Android physical phone (dev or preview build) | player              |
| Android emulator               | second player / quick checks    |
| Laptop browser (web)           | host / display                  |
| iPhone / iOS simulator         | before public release           |

Network scenarios to run from Phase 4 on: Wi-Fi, mobile data, Wi-Fi ↔ mobile data switch,
internet off/on, app backgrounded during a game. Expected behaviour is written into each
manual test case.

## Running everything (copy-paste)

```bash
docker compose up -d
cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check . && cd ..
cd apps/mobile && npm test && npm run lint && npm run typecheck && cd ../..
cd apps/web && npm run lint && npm run typecheck && npm run test:e2e && cd ../..
```
