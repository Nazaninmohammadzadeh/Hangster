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

## Current results (Phase 2, 2026-10-03)

| Suite                         | Result                       |
| ----------------------------- | ---------------------------- |
| Backend pytest                | 186 passed (Phase 1: 103) — new: mode registry consistency, publish validation for every mode and rule, visibility matrix (draft/archived/private/unlisted/inactive category, author vs. others), discover sections, search/filters/orderings/pagination, invalid filters, search rate limit, query-count guards (discover 5, list 2, detail 1), seed catalog validity/idempotence/rollback, admin actions, Django 404/403 error envelope |
| Backend Ruff lint / format    | clean / clean                |
| Backend migrations check      | no missing migrations        |
| Backend `check --deploy` (prod settings) | 1 warning: W021 HSTS preload (intentional until the domain is final) |
| Mobile Jest                   | 93 passed (19 suites; Phase 1: 74) — new: catalog API paths, retry policy, Home shelves/empty/error, Discover search (debounced), filters, clear, pagination, category screen, quiz page (solo, party, not found) |
| Mobile ESLint / Prettier / tsc / expo-doctor | clean / clean / clean / 21 of 21 checks |
| Mobile `expo export -p android` | bundle built (Hermes, 3.1 MB) |
| Web ESLint / tsc              | clean (no web changes in Phase 2) |
| Web Playwright (incl. `next build`) | 20 passed (10 × desktop + mobile Chromium) |

Also verified by hand against the running stack (seeded catalog) in the Expo web preview, light
and dark: Home shelves and category tiles, search bar → Discover with the keyboard focused,
debounced search (one request per finished word), mode filter → empty state → *Clear filters*,
category deep link, quiz pages for a solo and a party game, the not-found page for an unknown
slug and its *Browse quizzes* button. Live API: 404/400 envelopes, `trending` empty with no plays.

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
