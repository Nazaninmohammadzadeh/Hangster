# Architecture

Status: **Phase 0** (foundation). Sections marked *planned* describe intent from the master plan
and are implemented in the phase noted.

## System overview

```
 ┌──────────────────────┐        ┌──────────────────────┐
 │ Expo app (players)   │        │ Next.js web          │
 │ iOS / Android        │        │ host · join · SEO    │
 └──────────┬───────────┘        └──────────┬───────────┘
            │ HTTPS (REST)  +  WSS (realtime)│
            └───────────────┬───────────────┘
                            ▼
             ┌──────────────────────────────┐
             │ Django (ASGI: Daphne/Uvicorn)│
             │  REST API (DRF)              │
             │  Channels consumers (WS)     │
             │  game engine (planned P4–5)  │
             │  Django admin (operations)   │
             └───────┬───────────────┬──────┘
                     ▼               ▼
              ┌────────────┐  ┌──────────────────────────┐
              │ PostgreSQL │  │ Redis                    │
              │ durable    │  │ channel layer, cache,    │
              │ data       │  │ rate limits (ephemeral)  │
              └────────────┘  └──────────────────────────┘
```

A **modular monolith**: one Django deployable serving HTTP and WebSockets from the same ASGI
application, split internally into Django apps with clear responsibilities. No microservices.

## Backend (`backend/`)

| Module                | Responsibility                                                    | Phase |
| --------------------- | ----------------------------------------------------------------- | ----- |
| `config/settings/`    | `base` (shared) → `dev`, `test`, `prod`; all values from env vars | 0     |
| `config/asgi.py`      | `ProtocolTypeRouter`: HTTP → Django, WebSocket → Channels with `OriginValidator` | 0 |
| `config/routing.py`   | aggregates every app's `websocket_urlpatterns`; unknown paths close with 4404 | 0 |
| `apps/core`           | health checks, server clock helpers, realtime envelope helpers    | 0     |
| `apps/accounts`       | custom `User` (UUID PK); auth endpoints, profiles                 | 0 / 1 |
| `apps/quizzes`        | categories, quizzes, questions, options, discovery *(planned)*    | 2     |
| `apps/games`          | sessions, rooms, players, answers, engine, modes *(planned)*      | 3–10  |
| `apps/social`         | friendships, favorites, achievements, XP *(planned)*              | 11    |
| `apps/reports`        | reports and moderation *(planned)*                                | 15    |

Layering inside an app (introduced as features arrive): `models` → `services` (domain logic,
transactions) → `serializers` / `consumers` / `views` (I/O only) → `permissions`. Views and
consumers never contain business rules; query helpers only where querysets get complex.

### Settings and configuration

- 12-factor: settings read environment variables via `django-environ`; `backend/.env` is a
  development convenience and never overrides real environment variables.
- `manage.py` defaults to `config.settings.dev`; `asgi.py`/`wsgi.py` default to
  `config.settings.prod`, which fails fast when required values are missing.
- DRF is secure by default (`IsAuthenticated`); public endpoints opt in with `AllowAny`.
- `CONN_MAX_AGE = 0` under ASGI until psycopg connection pooling is introduced.
- All timestamps are stored in UTC (`USE_TZ = True`, `TIME_ZONE = "UTC"`).

### Health checks

| Endpoint                 | Purpose                    | Checks                                         |
| ------------------------ | -------------------------- | ---------------------------------------------- |
| `GET /api/health/live/`  | liveness (process is up)   | none                                           |
| `GET /api/health/`       | readiness / diagnostics    | PostgreSQL `SELECT 1`, Redis `PING`, channel-layer send→receive round trip |

Checks run concurrently with a 3 s timeout each. `200` when all pass, `503` with the same body
shape when any fails. Error details are only exposed when `DEBUG` is on. Both responses carry
`server_time` and `Cache-Control: no-store`.

### WebSockets

- Served by the same ASGI app at `/ws/...`; Redis-backed channel layer in dev/prod, in-memory in
  tests.
- `OriginValidator` with `WS_ALLOWED_ORIGINS` (`*` only in development) protects against
  cross-site WebSocket hijacking.
- Message format and close codes: [`realtime-protocol.md`](realtime-protocol.md).
- Daphne ≥ 4.2.2 enforces 1 MiB message/frame limits by default (CVE-2026-44545 fix).

## Mobile (`apps/mobile/`)

- Expo SDK 57, Expo Router with routes only in `src/app`; tabs in `src/app/(tabs)` rendered by
  `NativeTabs` (native tab bars; a simple web variant exists for the dev-only web preview).
- Server state: TanStack Query (`src/lib/query-client.ts`); refetch on app foreground.
  Local UI state: React state. A dedicated realtime game-state layer arrives in Phase 4.
- Networking: `src/lib/api/client.ts` (typed errors, timeouts, cancellation),
  `src/lib/realtime/*` (WebSocket helpers).
- Design tokens in `src/constants/theme.ts` (colors with AA contrast in light/dark, spacing,
  radius, type scale, 48 dp minimum touch target).
- i18n: i18next + expo-localization; English only, all strings in `src/i18n/locales`.
- Variants via `APP_VARIANT` (`app.config.ts`): development / preview / production with
  distinct application ids; cleartext HTTP only in development and preview.
- Secure storage (expo-secure-store) for tokens arrives with auth in Phase 1.

## Web (`apps/web/`)

- Next.js 16 App Router; server components by default, client components only where needed
  (`'use client'`). Tailwind CSS 4 with the same color tokens as mobile.
- next-intl for strings (`messages/en.json`), locale `en` until more languages are added.
- Browser → Django directly (CORS allowed for localhost and private LAN ranges in development).
  The cookie / BFF strategy for authenticated web sessions is decided in Phase 1.
- Planned: large-screen host mode (Phase 14), browser join page (Phase 4/13), SEO quiz pages
  (Phase 13).

## Backend URL discovery

| Client                          | Rule                                                                   |
| ------------------------------- | ---------------------------------------------------------------------- |
| Mobile, development             | `EXPO_PUBLIC_API_URL` if set, else `http://<Metro host IP>:8000`       |
| Mobile, preview / production    | `EXPO_PUBLIC_API_URL` (EAS environment variable) — required            |
| Web (browser)                   | `NEXT_PUBLIC_API_URL` if set, else `<page protocol>//<page host>:8000` |
| WebSocket URL                   | `*_WS_URL` if set, else the API URL with `http→ws`, `https→wss`        |

So a phone that loads Metro or the web app from `192.168.1.20` automatically talks to the
backend at `192.168.1.20:8000`, with no per-network configuration.

## Environments

| Concern            | Development                     | Production (planned)                      |
| ------------------ | ------------------------------- | ----------------------------------------- |
| Django settings    | `config.settings.dev`, DEBUG on | `config.settings.prod`, HTTPS, HSTS       |
| Hosts / origins    | `*` (LAN testing)               | explicit `ALLOWED_HOSTS`, `WS_ALLOWED_ORIGINS`, CORS |
| PostgreSQL / Redis | Docker Compose, localhost only  | managed services                          |
| Mobile build       | dev client / Expo Go            | EAS production build (AAB / IPA)          |
| Secrets            | local `.env` files (gitignored) | platform secret manager                   |

## Cross-cutting rules

- Time: UTC everywhere on the server; clients convert for display; the server clock is the only
  authority for game timing (clients estimate an offset — see the health WebSocket).
- Errors: every request has loading / success / empty / error / retry states in the UI.
- Accessibility: text + symbol for status (never color alone), roles/labels on controls, 48 dp
  touch targets, reduced-motion respected on web.
- Security: no secrets in `EXPO_PUBLIC_*` / `NEXT_PUBLIC_*`; database and Redis bound to
  localhost in development; authorization always enforced server-side.
