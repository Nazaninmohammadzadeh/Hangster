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
  are dropped with `CLIENT KILL` (simulating a restart/failover) and must recover.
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

## Current results (Phase 3, 2026-10-03)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 222 passed (Phase 2: 186) — new: speed scoring and rounding, answers hidden until a question ends, guest and account starts, solo-playable and published-only rules, rate limit, snapshot isolation from quiz edits, correct/wrong/duplicate/invalid/late answers, network grace, lazy timeout on read, idempotent next, whole game with summary and play count, Trending after a finished game, quitting, 404 for foreign games and tokens, history, admin, query bound for state reads |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Mobile Jest                   | 121 passed (24 suites; Phase 2: 93) — new: server clock estimation, games API credentials, active game storage (incl. a load/start race), play screen (answer → result → next, wrong answer, time up with server verdict, retry after a network error, too-late answer, summary and play again, quit, history game via account, unavailable game), quiz page start/error, Games tab (guest, history, empty, continue), no retry after a timeout, content kept when a refresh fails |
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
