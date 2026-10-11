# Architecture

Status: **Phase 3** (solo classic quiz) on top of Phases 0–2. Sections marked *planned*
describe intent from the master plan and are implemented in the phase noted.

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
| `apps/core`           | health checks, clock, realtime envelope, API error envelope, throttle base, dev mailer | 0–1 |
| `apps/accounts`       | `User` (UUID PK), `Profile`, sessions (`RefreshToken`), auth + profile API, password reset | 0–1 |
| `apps/quizzes`        | game mode registry, categories, quizzes, questions, options, publish validation, discovery API, seed catalog | 2 |
| `apps/games`          | game sessions, players, question snapshots, answers, mode engines, solo API and history; rooms and realtime *(planned, Phase 4+)* | 3–10 |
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
- Every DRF error uses one envelope with stable codes (`apps/core/api.py`, [api.md](api.md)).
- Email uses Django 6.1 `MAILERS`: SMTP to Mailpit in development (inbox at
  http://localhost:8025; `DEV_MAILER=console` prints to the terminal), SMTP from env vars in
  production, the locmem outbox in tests.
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
  tests. Its Redis socket timeout (15 s) is longer than the layer's 5 s blocking receive
  (ADR-0032).
- `apps.core.consumers.EnvelopeConsumer` validates every frame (JSON object, `request_id`) and
  hands `handle(type, payload, request_id)` to the endpoint; `/ws/health/` and
  `/ws/games/<id>/` build on it.
- `OriginValidator` with `WS_ALLOWED_ORIGINS` (`*` only in development) protects against
  cross-site WebSocket hijacking.
- Message format and close codes: [`realtime-protocol.md`](realtime-protocol.md).
- Daphne ≥ 4.2.2 enforces 1 MiB message/frame limits by default (CVE-2026-44545 fix).

## Authentication and sessions (Phase 1)

| Concern | Decision |
| --- | --- |
| Identity | `accounts.User` (UUID) + `Profile` (display name, preset avatar). Sign in with email or username, case-insensitive. |
| Passwords | Argon2id; Django validators (≥ 8 chars, not common, not numeric-only, not similar to username/email). |
| Access token | 15-minute HS256 JWT (PyJWT) with its own `JWT_SIGNING_KEY`; verified statelessly on each request; will authenticate WebSockets in Phase 4. |
| Refresh token | Opaque, 30 days sliding, single use; SHA-256 hash stored in `RefreshToken`; rotation on every refresh; reuse of a rotated token revokes the whole session family. |
| Logout / reset | Logout revokes the session; a password reset revokes every session of the account. |
| Rate limits | Per client IP: login 10/min, register 20/h, refresh 60/min, password reset 5/h (env-tunable). |
| Mobile storage | Refresh token + cached profile in `expo-secure-store` (Keystore/Keychain); access token in memory only. |
| Mobile refresh | Single-flight (one refresh shared by concurrent 401s), scheduled with `access_expires_in` on the device clock; a rejected refresh signs out, a network failure keeps the session. |
| Guests | The app is fully usable signed out; joining games will never require an account (Phase 4 guest tokens). |
| Password reset | Emailed one-time link (1 hour) to the web page `/reset-password`; no deep links needed. |
| Web sessions | *Planned* with the host screen: same-origin backend-for-frontend with an HttpOnly refresh cookie (ADR-0010). |

Full endpoint reference: [api.md](api.md).

## Quiz catalog and discovery (Phase 2)

| Concern | Decision |
| --- | --- |
| Game modes | `apps/quizzes/modes.py` is the single registry (`GameMode`, `QuestionType`, `MODE_RULES`): allowed question types, option counts, scored vs. opinion answers, solo/social, minimum players, timing defaults. Validation, serializers and (later) the engine read it; nothing hardcodes mode rules. |
| Content model | `Category` → `Quiz` (UUID, shareable `slug`, `author` null for official content, `visibility`, `status`, emoji/color cover) → `Question` (type, text, time limit 5–120 s, points ≤ 2000, `config` JSON for mode extras) → `Option` (`is_correct` True/False for scored questions, null for opinions). |
| Publishing | `services.publish_quiz` runs `validation.validate_quiz` (title, 3–50 questions, types allowed by the mode, option counts, exactly one correct option when scored, none when opinion, time limits, points) and is the only way to publish — for seed content now and user quizzes in Phase 12. Problems have stable codes. |
| Visibility | One place (`selectors.py`): listed = published + public + active category; unlisted by link only; private/draft/archived for the author only, 404 for everyone else. |
| Discovery | `GET /api/discover/` returns every Home shelf in one request (fixed query count, no N+1). Ordering is deterministic (plays, likes, newest, title); `trending` only contains quizzes that were played. Search is `icontains` per word over title, description and category name — enough for a small catalog, replaced by PostgreSQL full-text/trigram search when the catalog grows (ADR-0023). |
| Answers stay on the server | Catalog responses never contain questions or correct answers; gameplay endpoints (Phase 3+) reveal them only when the server decides. |
| Seed content | `python manage.py seed_catalog` loads `apps/quizzes/seed/` (12 categories, 15 official quizzes covering all 7 modes) idempotently with stable UUID v5 ids; every quiz passes the same publish validation (ADR-0022). |

## Solo games (Phase 3)

| Concern | Decision |
| --- | --- |
| Transport | REST for solo games; the same engine gets WebSockets with live rooms (Phase 4). |
| Authority | Server-side state machine, deadlines (`ends_at` + 750 ms grace), answer validation and scoring; clients send intents and never scores. |
| Credentials | A per-game player token (guests and accounts alike) sent as `Authorization: Player <token>`; stored hashed on the server and in the OS keystore on the phone. Signed-in owners can also open their games with their account. |
| History | Finished games of signed-in players (`/api/games/history/`); questions are copied into each game, so history never changes when quizzes are edited. Completed games feed `play_count` (Trending). |
| Resume | The phone keeps the game in progress (id + token) in secure storage: Home and the Games tab offer *Continue playing*, also after an app restart; expired questions come back as timeouts. |

## Live rooms (Phase 4) and live play (Phase 5)

| Concern | Decision |
| --- | --- |
| Seats | REST: `POST /api/games/live/` (host) and `/api/games/join/` (6-digit code) return a player token, as for solo games; guests need only a name. |
| Live updates | One WebSocket per player and device (`/ws/games/<id>/`). Authentication in the first message (`game.auth`), never in the URL. After every committed change the room's channel group is notified and each socket sends its own player the full state (`game.state_sync`) — no deltas to replay, reconnect = resync (ADR-0031). |
| Presence | One row per authenticated socket, refreshed by the 20 s heartbeat and expiring after 45 s, so dead sockets never stay "online" (ADR-0035). Clients keep the socket only while the room is on screen and the app is in the foreground. |
| Play | `apps/games/live.py`: countdown → question → reveal → leaderboard → … → finished, each phase ending at a stored deadline. Every request and socket calls `advance_due`; each socket also wakes up at the next deadline — no scheduler process (ADR-0034). Bursts of changes are merged into fewer state syncs per socket. |
| Commands | Start, answer, next (host, ends the reveal/leaderboard early) and leave are REST calls (status codes, idempotency, same error envelope); the socket carries state, presence and the heartbeat. |
| Host | Usually a playing phone; or a shared screen (web `/host`, `plays=false`) that runs the game without playing. A host who disconnects doesn't stop the game (ADR-0036). |
| Clients | Mobile: `src/lib/realtime/game-socket.ts`, `src/hooks/use-live-game.ts`, `src/screens/play/live-room.tsx` (lobby), `live-question.tsx`, `live-standings.tsx`, join/host modals. Web: `/join` and `/room/[id]` (players; token per tab in `sessionStorage`), `/host` + the host screen (`host-screen.tsx`); countdowns on an estimated server clock. |

## Mobile (`apps/mobile/`)

- Expo SDK 57, Expo Router with routes only in `src/app`; tabs in `src/app/(tabs)` rendered by
  `NativeTabs` (native tab bars; a simple web variant exists for the dev-only web preview).
- Server state: TanStack Query (`src/lib/query-client.ts`); refetch on app foreground.
  Local UI state: React state. Live room state arrives over the game socket and is written into
  the same query cache (newest `seq` wins), so screens read one source.
- Networking: `src/lib/api/client.ts` (typed errors, timeouts, cancellation),
  `src/lib/realtime/*` (WebSocket helpers).
- Design tokens in `src/constants/theme.ts` (colors with AA contrast in light/dark, spacing,
  radius, type scale, 48 dp minimum touch target).
- i18n: i18next + expo-localization; English only, all strings in `src/i18n/locales`.
- Variants via `APP_VARIANT` (`app.config.ts`): development / preview / production with
  distinct application ids; cleartext HTTP only in development and preview.
- Session layer in `src/lib/auth/` (secure store, Zustand auth state, single-flight refresh);
  auth screens are modal routes (`sign-in`, `sign-up`, `forgot-password`, `edit-profile`).
- Catalog (Phase 2): `src/lib/api/catalog.ts` + query hooks in `src/hooks/use-catalog.ts`;
  Home shows the discover shelves, the Discover tab searches (debounced) and filters by mode,
  category and order with infinite scroll; `quiz/[slug]` and `category/[slug]` are stack screens
  pushed above the tabs. Queries retry once on quick network failures and 5xx, never on 4xx or after a timeout (10 s per request); a failed refresh keeps the content already on screen. Tabs stay mounted, so catalog screens refresh out-of-date lists whenever they come into view, and a quiz that answers 404 is dropped from every cached list at once.
- Games (Phase 3): `src/lib/api/games.ts`, hooks in `src/hooks/use-game.ts` (cached game state,
  newest `seq` wins, actions replace it with the server's answer), `src/lib/games/server-clock.ts`
  (clock offset from `server_time`), `src/lib/games/active-game.ts` (game in progress in secure
  storage). `play/[id]` is a full-screen stack screen: countdown, options, result, summary; the
  Games tab lists the history.

## Web (`apps/web/`)

- Next.js 16 App Router; server components by default, client components only where needed
  (`'use client'`). Tailwind CSS 4 with the same color tokens as mobile.
- next-intl for strings (`messages/en.json`), locale `en` until more languages are added.
- Browser → Django directly (CORS allowed for localhost and private LAN ranges in development).
  The cookie / BFF strategy for authenticated web sessions is decided in Phase 1.
- `/reset-password` completes password resets from the emailed link (Phase 1).
- `/join` (optional `?code=`) and `/room/[id]` let a browser tab take a seat in a live room
  and play it (Phases 4–5); the player token lives in that tab's `sessionStorage`, so each tab
  is a separate player and a closed tab leaves no credential behind.
- `/host` (Phase 5): pick a live-playable quiz and run the room on this screen — big code and
  join address, players, the question for everyone, reveal, leaderboard, final standings;
  Space/Enter/Esc shortcuts. Polished large-screen design: Phase 14.
- Planned: SEO quiz pages (Phase 13).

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
