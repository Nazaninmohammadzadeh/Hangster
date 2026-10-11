# Hangster

A worldwide social quiz and party-game platform: quiz night, party games, friend quizzes and
couple games in one place. Create a room, share a 6-digit code, play together.

> **Status: Phase 6 — This or That** (group voting with the split, who chose what and group
> results) on top of Phase 5 (classic live quiz on phones, browsers and a shared host screen).
> Both wait for one combined manual gate. Phases 0–4 accepted.
> The product specification is [`docs/master-plan.md`](docs/master-plan.md); phases are
> completed one at a time and each ends at a manual test gate
> ([`docs/manual-test-checklist.md`](docs/manual-test-checklist.md)).

## Stack (verified 2026-10-02)

| Part           | Technology                                                                        |
| -------------- | --------------------------------------------------------------------------------- |
| Mobile         | Expo SDK 57 (React Native 0.86, React 19.2), Expo Router, TanStack Query, i18next |
| Web            | Next.js 16.3 (App Router), React 19.2, Tailwind CSS 4, next-intl                  |
| Backend        | Django 6.1, Django REST Framework 3.18, Channels 4.3 + Daphne 4.2 (ASGI)          |
| Data           | PostgreSQL 18, Redis 8, Mailpit (Docker Compose for local development)           |
| Tooling        | Python 3.13 via uv, Node 22 + npm, pytest, Ruff, Jest + RNTL, Playwright, ESLint  |

Why these versions and alternatives considered: [`docs/decisions.md`](docs/decisions.md).
API reference: [`docs/api.md`](docs/api.md).

## Repository layout

```
apps/
  mobile/          Expo app (players)            → apps/mobile/README.md
  web/             Next.js app (host, join, SEO)  → apps/web/README.md
backend/           Django project
  config/          settings (base/dev/test/prod), urls, asgi, websocket routing
  apps/core/       health checks, server clock, realtime protocol helpers
  apps/accounts/   users, profiles, sessions (rotating refresh tokens), auth API, password reset
  apps/quizzes/    game mode registry, catalog, discovery, seed content
  apps/games/      solo games, live rooms, game socket
docs/              architecture, protocol, game engine, testing, decisions, master plan
docker-compose.yml PostgreSQL + Redis for local development
```

## Prerequisites

- Node.js ≥ 22.13 and npm
- [uv](https://docs.astral.sh/uv/) (installs the right Python 3.13 automatically)
- Docker Desktop
- For phones: Android device on the same Wi-Fi (Expo Go for Phase 0, or an EAS development build)

## Quick start (Windows PowerShell; same commands on macOS/Linux)

```bash
# 1. Infrastructure (from the repository root)
copy .env.example .env                 # macOS/Linux: cp .env.example .env
docker compose up -d

# 2. Backend
cd backend
copy .env.example .env                 # then set DJANGO_SECRET_KEY and JWT_SIGNING_KEY to long random strings
uv sync
uv run python manage.py migrate
uv run python manage.py seed_catalog   # official categories + quizzes (safe to re-run)
uv run python manage.py runserver 0.0.0.0:8000

# 3. Web (new terminal)
cd apps/web
npm install
npm run dev                            # http://localhost:3000

# 4. Mobile (new terminal)
cd apps/mobile
npm install
npm run start:go                       # Expo Go; or `npm start` for a development build
```

| Service    | URL                                  |
| ---------- | ------------------------------------ |
| Backend    | http://localhost:8000/api/health/    |
| Admin      | http://localhost:8000/admin/         |
| Web        | http://localhost:3000                |
| Metro      | http://localhost:8081                |
| PostgreSQL | 127.0.0.1:5433 (not exposed to LAN)  |
| Redis      | 127.0.0.1:6379 (not exposed to LAN)  |
| Mailpit    | http://localhost:8025 — development email inbox (nothing is sent to real mailboxes) |

Phones reach the backend through your computer's LAN IP on port 8000; the apps work this out
automatically in development (see [`docs/architecture.md`](docs/architecture.md#backend-url-discovery)).

## Tests and checks

```bash
cd backend;     uv run pytest; uv run ruff check .; uv run ruff format --check .
cd apps/mobile; npm test; npm run lint; npm run typecheck; npm run doctor
cd apps/web;    npm run lint; npm run typecheck; npm run build; npm run test:e2e
```

Details: [`docs/testing.md`](docs/testing.md).

## Troubleshooting

- **Phone can't reach the backend** — same Wi-Fi? Allow Python/Node in the Windows firewall
  prompt. If the prompt was dismissed, Windows created a *Block* rule: open Windows Security →
  Firewall & network protection → *Allow an app through firewall* → Change settings → tick
  both Private and Public for the `python.exe` whose path is
  `…\AppData\Roaming\uv\python\cpython-3.13.3-…\python.exe`. Some routers isolate Wi-Fi clients
  ("AP isolation"); then use USB:
  `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:8000 tcp:8000` and set
  `EXPO_PUBLIC_API_URL=http://localhost:8000` in `apps/mobile/.env`.
- **Expo Go says the project's SDK is incompatible** — connect the phone by USB and press `a`
  in the Expo terminal; Expo CLI installs the matching Expo Go. Long term, use a development
  build (`apps/mobile/README.md`).
- **`.venv` broken / "No interpreter found" in a new terminal** — run `uv sync` in `backend/`;
  uv recreates the environment and downloads Python 3.13 if needed.
- **Port 5432 already in use** — expected if a native PostgreSQL runs; Docker uses 5433.
- **`ERR_SWC_NATIVE_CACHE` from Next.js** — handled by `apps/web/swc-native-cache.ts`.

## Workflow

Each phase is developed on a `phase-N/<topic>` branch with small commits and merged into
`main` only after its manual test gate passes. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the rules every
contributor follows.
