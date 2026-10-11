# Decision records

Short ADRs: context → decision → consequences. Newest last. Versions verified on 2026-10-02
against PyPI, npm and official docs.

---

## ADR-0001 — Monorepo with independent apps, npm, no shared packages yet

**Context.** Mobile (Expo), web (Next.js) and backend (Django) live together. Expo SDK 57 pins
React 19.2.3 while Next.js 16.3 ships React 19.2.8; hoisting React in an npm workspace risks
duplicate/mismatched React copies. pnpm/bun are not installed on the dev machine.

**Decision.** One Git repository; `apps/mobile` and `apps/web` are independent npm projects
with their own lockfiles; no root `package.json` or workspaces. Small duplicated client code
(health types, status mapping) is accepted. Revisit a `packages/shared-types` package in
Phase 4, when realtime protocol types become large enough to justify it.

**Consequences.** Simple installs and predictable EAS builds; a little duplication to keep in
sync (both files reference each other in comments).

## ADR-0002 — Django 6.1 + Channels 4.3.2 + Daphne 4.2.3 on Python 3.13 (uv)

**Context.** Latest stable: Django 6.1.1 (Python 3.12–3.14, PostgreSQL 15+). Channels' latest
release 4.3.2 (Nov 2025) declares Django ≤ 6.0. Compared `4.3.2...main` on GitHub: 17 commits,
**no changes to the `channels/` package** — only CI, docs and test files — and `main` runs its
test matrix against Django 6.1. Daphne 4.2.2+ fixes CVE-2026-44545 (unbounded WebSocket
message size) and CVE-2026-44546 (header injection). simplejwt 5.5.1 (Jul 2025) declares
Django ≤ 5.2 — relevant for Phase 1.

**Decision.** Django `~=6.1.1`, DRF `~=3.18.1`, Channels `~=4.3.2`, channels-redis `~=4.3.0`,
Daphne `~=4.2.3`, psycopg 3. Python 3.13 managed by uv with `python-preference = "only-managed"`
(never the Microsoft Store/conda interpreters, whose paths change on update). Our backend
suite (22 tests incl. WebSocket and Redis channel-layer tests) passes on Django 6.1.

**Alternatives.** Django 5.2 LTS (all libraries declare support; security fixes until Apr 2028)
— kept as the fallback if a 6.1 incompatibility appears. Django 6.0 — already out of mainstream
support.

**Consequences.** Re-check Channels/simplejwt releases at each phase. Phase 1 must verify the
JWT library on Django 6.1 before adopting it.

## ADR-0003 — PostgreSQL 18 and Redis 8 in Docker Compose; host port 5433

**Context.** PostgreSQL 18.6 is the newest stable (19 is beta). The postgres 18+ image stores
data under `/var/lib/postgresql/<major>/docker`. A native PostgreSQL 17 service occupies 5432 on
the dev machine.

**Decision.** `postgres:18-alpine` with the volume mounted at `/var/lib/postgresql`;
`redis:8-alpine` without persistence (Redis holds only ephemeral data). Both bind to
`127.0.0.1` only; PostgreSQL on host port 5433 (configurable in the root `.env`).

## ADR-0004 — Only data services are containerized during early development

**Decision.** Django, Next.js and Expo run on the host for fast reloads and native debugging;
Docker runs only PostgreSQL and Redis (master plan §42). A production Dockerfile for the
backend is added when deployment is set up.

## ADR-0005 — Custom user model with UUID primary key from day one

**Context.** Django cannot cleanly swap `AUTH_USER_MODEL` after the first migration.

**Decision.** `accounts.User(AbstractUser)` with a UUID primary key, created in Phase 0 before
any migration. Profile fields arrive in Phase 1.

**Consequences.** Non-enumerable user ids in APIs; JWT libraries must serialize UUID ids (most
do).

## ADR-0006 — Environment-driven settings split; secure defaults

**Decision.** `config/settings/{base,dev,test,prod}.py` reading environment variables
(django-environ). `manage.py` defaults to dev; `asgi.py`/`wsgi.py` default to prod, which fails
fast without required variables. DRF default permission `IsAuthenticated`. Health endpoints hide
error details unless `DEBUG`. `check --deploy` on prod settings leaves only W021 (HSTS preload),
deliberately off until the production domain is final.

## ADR-0007 — Realtime protocol v1 and WebSocket security

**Decision.** Versioned JSON envelope (`v`, `type`, `ts`, `seq`, `request_id`, `payload`),
`<domain>.<event>` names registered in `docs/realtime-protocol.md` before implementation,
error events that keep the socket open, application close codes 44xx sent after accepting the
handshake (browsers/React Native cannot read handshake HTTP statuses). Origins are validated
with `OriginValidator` (`WS_ALLOWED_ORIGINS`; `*` only in development).

## ADR-0008 — Expo SDK 57 with development builds as the source of truth

**Context.** Expo SDK 57 (RN 0.86, React 19.2.3, Node ≥ 22.13) is the latest stable; SDK 58 is
in beta. Expo Go for SDK 55+ is not available on the iOS App Store; on Android, Expo CLI can
install the matching Expo Go. Native tabs live at `expo-router/unstable-native-tabs` in SDK 57
and become `expo-router/native-tabs` with the same API in SDK 58.

**Decision.** Default template structure (`src/app` routes only). `NativeTabs` for the five
tabs (+ a small web variant for the dev-only web preview). `expo-dev-client` installed and
`eas.json` profiles development / preview / production. `APP_VARIANT` gives each variant its own
application id so they install side by side; cleartext HTTP is allowed only for development and
preview (LAN backend). Expo Go is allowed for the Phase 0 smoke test only.

**Consequences.** Changing the SDK 58 import path is a one-line migration. `eas init` cannot
write into `app.config.ts`; the project id goes into `app.json`.

## ADR-0009 — Backend URL discovery in development

**Decision.** Mobile derives the backend from the Metro host (`<LAN-IP>:8000`); web derives it
from the page host. Explicit `EXPO_PUBLIC_API_URL` / `NEXT_PUBLIC_API_URL` override (required
for preview/production builds). Backend dev settings allow `ALLOWED_HOSTS=*` and CORS for
localhost and private LAN ranges; Next.js `allowedDevOrigins` allows LAN devices.

**Consequences.** No per-network configuration when the PC's IP changes; dev-only
permissiveness never reaches production settings.

## ADR-0010 — Next.js 16 + next-intl; browser calls Django directly (for now)

**Decision.** Next.js 16.3 App Router, Tailwind CSS 4, next-intl (English). In Phase 0 the
browser calls Django directly (CORS in dev). The authenticated-web strategy (HTTP-only cookies
via same-origin routing/BFF vs. direct calls) is decided in Phase 1 with its own ADR.

**Update (Phase 1).** No web screen needs a signed-in user yet (the reset page is token-based),
so web sessions are deferred to the host screen. Intended design: a same-origin
backend-for-frontend route that keeps the refresh token in an HttpOnly, Secure, SameSite=Lax
cookie and gives the browser only short-lived access tokens.

## ADR-0011 — Keep the `@swc/core` native cache inside the project

**Context.** next-intl's config plugin loads `@swc/core` 1.16, which unpacks its native addon
into `%LOCALAPPDATA%\swc` and refuses directories that another principal can modify. On this
machine `%LOCALAPPDATA%` grants full control to a sandbox AppContainer SID, so every
`next build`/`next typegen` failed with `ERR_SWC_NATIVE_CACHE`. Changing the folder's ACL is a
system security change and out of scope.

**Decision.** `apps/web/swc-native-cache.ts` sets `SWC_NATIVE_BINDING_CACHE` (unless already
set) to `node_modules/.cache/swc-native`, imported first in `next.config.ts`. SWC still
validates that directory, so no check is bypassed.

## ADR-0012 — Phase branches merged after the manual gate

**Decision.** `main` holds only work whose manual test gate passed. Each phase is built on
`phase-N/<topic>` with small conventional commits and merged after the gate is PASS.

## ADR-0013 — Self-healing Redis connections

**Context.** Found while verifying the Phase 0 manual tests: after `docker compose restart
redis`, HTTP health recovered but the next WebSocket ping crashed the consumer (close 1011,
`ConnectionError: Connection closed by server`). redis-py 8.1 defaults to zero retries and no
health checks; channels_redis passes no extra options, so every pooled connection was dead
after the restart.

**Decision.** `config/redis_options.py` gives the channel layer (async) and the cache (sync)
`health_check_interval=15`, TCP keep-alive and reconnect-and-retry (3 attempts, exponential
backoff from 50 ms) on connection/timeout errors. Consumers report infrastructure failures as
`<domain>.error` events instead of crashing. Regression tests drop the layer's Redis
connections with `CLIENT KILL` and prove both the old failure and the recovery.

**Consequences.** A Redis restart/failover no longer requires restarting Django. A command that
failed mid-flight may be retried; game events are designed to be idempotent on clients (`seq`).

## ADR-0014 — Own JWT access tokens + rotating, hashed refresh tokens (no simplejwt)

**Context (Phase 1).** djangorestframework-simplejwt's latest release (5.5.1, Jul 2025) declares
Django ≤ 5.2 and its CI stops at Django 6.0; it also has no refresh-token *reuse detection*. The
same token primitives are needed later for WebSocket authentication and guest player tokens.

**Decision.** PyJWT 2.15 for short-lived HS256 access tokens (15 min, dedicated
`JWT_SIGNING_KEY`, required claims, algorithm pinned, `none` rejected). Refresh tokens are
opaque random strings stored only as SHA-256 hashes, rotated on every use, grouped in families
(one per sign-in); presenting a rotated token revokes the family. Logout revokes the family;
password reset revokes all families.

**Consequences.** ~200 lines we own, covered by 19 session tests (rotation, reuse, expiry,
tampering, `alg=none`, disabled users). Clients must refresh single-flight. Revisit simplejwt
(or allauth headless) if social login needs it.

## ADR-0015 — One API error envelope with stable codes; clients own the wording

**Decision.** All DRF errors return `{"error": {"code", "message", "fields"?, "retry_after"?}}`
(apps/core/api.py). Validation errors keep Django/DRF codes per field (e.g.
`password_too_common`); single form-level errors surface as their own code. Mobile and web map
codes to translated text and fall back to the English message for unknown codes.

**Consequences.** i18n-ready errors; adding a language never touches the backend.

## ADR-0016 — Argon2id password hashing

**Decision.** `Argon2PasswordHasher` first in `PASSWORD_HASHERS` (Django's recommendation),
PBKDF2/scrypt kept to verify any older hashes. Tests use MD5 only for speed.

## ADR-0017 — Password reset via an emailed link to the web app

**Context.** Deep links add complexity the master plan defers; reset links must work on any
device and email client.

**Decision.** `POST /api/auth/password-reset/` always answers 202; the email links to
`<FRONTEND_URL>/reset-password?uid&token` (Django's token generator: single use, 1 hour).
Development sends real SMTP to **Mailpit** (docker compose, inbox at http://localhost:8025) so the
whole delivery path is exercised and links are clickable; `DEV_MAILER=console` prints readable
emails to the backend terminal instead. If sending fails, the API still answers 202 (a 500 would
reveal that the account exists) and logs the error. Production SMTP credentials come from env
vars at deployment time.

## ADR-0018 — Preset emoji avatars served by the API

**Decision.** Twelve preset avatars (`key`, `emoji`, `color`) defined once in the backend and
listed at `/api/profiles/avatars/`; profiles store the key. No uploads in Phase 1 (object storage
comes later); guests will pick from the same set when joining games.

## ADR-0019 — Usernames: 3–20 `[A-Za-z0-9_]`, case-insensitive unique, reserved list

**Decision.** Usernames are friend-findable handles; `Lower(username)` and `Lower(email)` unique
constraints (email constraint ignores blanks), reserved names (admin, hangster, support, …),
display names 1–30 characters after whitespace normalisation. Username changes are out of scope
for Phase 1.

## ADR-0020 — ARIA props instead of `accessibilityState`

**Context.** React Native Web 0.21 ignores `accessibilityState`, so selected avatars and busy
buttons were not announced in the web preview; React Native 0.71+ supports ARIA props natively.

**Decision.** Use `aria-checked`, `aria-selected`, `aria-disabled`, `aria-busy` (and
`accessibilityRole`/`accessibilityLabel`, which both platforms map) in shared components.

## ADR-0021 — One game mode registry drives content rules (and later the engine)

**Context (Phase 2).** Seven modes differ in question types, option counts, whether answers can
be right or wrong, solo play and minimum players. Spreading these rules over serializers,
validation, clients and the engine would let them drift apart.

**Decision.** `apps/quizzes/modes.py` holds `GameMode`/`QuestionType` enums and an immutable
`MODE_RULES` table. Publish validation, API serializers (`is_social`, `is_solo_playable`,
`min_players`) and, from Phase 3, the engine read it. Opinion questions store
`Option.is_correct = null`; scored questions need exactly one `True`. Who-knows-me and couple-match
answers are decided at runtime, so their stored options have no correct answer.

**Consequences.** Adding a mode = one enum value + one rules entry + its engine class; tests
assert every mode has consistent rules and that a valid quiz of every mode publishes.

## ADR-0022 — Seed catalog as JSON with stable UUID v5 ids and the normal publish gate

**Context.** Phase 2 must feel real without fake data, and seed content will be re-loaded and
edited many times; later game history will reference questions and options.

**Decision.** Official quizzes live in `apps/quizzes/seed/*.json` (reviewed like code) and are
loaded by `manage.py seed_catalog`: categories and quizzes matched by slug, questions and
options by UUID v5 ids derived from slug + position, so re-seeding updates rows in place.
Correct answers are written first in the file and shuffled with a seed derived from the quiz, so
positions vary but stay stable. Every quiz passes `publish_quiz`; one invalid file aborts the
whole load (one transaction). Official content has `is_official=True` and no author. Facts that
go stale quickly (current champions, records, prices) are avoided.

**Consequences.** Deterministic, reviewable content with no fixtures to hand-maintain. Editing
a question's position changes its id (acceptable while no history references seed questions;
revisit before Phase 3 stores answers if content is reordered).

## ADR-0023 — Simple substring search first; PostgreSQL full-text later

**Decision.** `GET /api/quizzes/?q=` requires every word (max 5) to appear in the title,
description or category name (`icontains`). It is predictable, language-agnostic and fast enough
for a catalog of hundreds of quizzes; search is rate limited (120/min per client).

**Consequences.** No ranking by relevance and no typo tolerance yet. When user-generated content
grows, move to PostgreSQL full-text search (`SearchVector` + GIN index) and `pg_trgm` for fuzzy
matching, behind the same endpoint.

## ADR-0024 — Engagement numbers are real or absent

**Context.** Master plan: never fake functionality. A discovery feed with invented play counts
or "trending" badges would mislead and later corrupt ranking.

**Decision.** `play_count`/`like_count` start at 0 and only services that record real plays or
likes change them. `trending` contains only quizzes with at least one play, so it stays empty
until Phase 3 records plays; the mobile app hides empty shelves and shows no play count for a
quiz nobody played. "Play" buttons that lead to features of later phases are shown disabled with
an explanation instead of failing or pretending.

**Consequences.** Home looks emptier at first (Featured, Play with friends, Categories, New)
but every number on screen is true.

## ADR-0025 — Solo games over REST, deadlines as data

**Context (Phase 3).** Solo play has one participant and nothing to broadcast; the master plan
still requires server-authoritative timing and scoring, and Phase 3 is the foundation for live
games.

**Decision.** Solo games use REST (`/api/games/…`). Each question has `started_at`/`ends_at`;
answers are accepted until `ends_at` + 750 ms (one-way network latency allowance; clients lock
at `ends_at`). There is no timer job: every request that touches a game first closes an expired
question as a timeout (under a row lock). `next` carries the question number it advances from,
so retries are idempotent. Every state change bumps `seq`; clients keep the highest.

**Consequences.** No scheduler or WebSocket needed for solo; a vanished client cannot hold a
question open. Live rooms will add a scheduler for broadcasts, but the same services stay the
source of truth.

## ADR-0026 — Player tokens are the game credential

**Decision.** Starting a game returns a random 32-byte `player_token` once; the server stores its
SHA-256. Game requests use `Authorization: Player <token>` — for guests and signed-in players
alike — so a game never depends on access-token refreshes mid-question. Signed-in starts also link
the game to the account (history), and the owner may read it with their access token. The phone
keeps the token of the game in progress in the OS keystore (memory only in the web preview).
Unknown or foreign games answer 404.

**Consequences.** Guests can play without an account (master plan §4); the same token design
will authenticate WebSocket players and guests in Phase 4.

## ADR-0027 — Questions are copied into each game

**Context.** ADR-0022 noted that re-seeding or editing quizzes could change questions that
history refers to.

**Decision.** When a game starts, every question (text, options, correct flags, time limit,
points, explanation) is copied into `GameQuestion.content`; the catalog question is kept as a
nullable reference. Play, scoring and history read only the copy.

**Consequences.** Quiz edits, re-seeding and deletions never change a game in progress or past
results; a few hundred bytes per question per game.

## ADR-0028 — Speed-weighted scoring; only completed games are plays

**Decision.** Classic scoring: a correct answer earns 50–100 % of the question's points depending
on server-measured speed (`round_half_up(points × (0.5 + 0.5 × time left / time limit))`), wrong
or missing answers 0. A game counts as a play (quiz `play_count`, which drives Trending and
Popular) only when it is completed; abandoned games don't count.

**Consequences.** Fast and correct beats slow and correct, but correctness always dominates;
popularity signals reflect people who actually played a quiz to the end.

## ADR-0029 — A removed quiz disappears everywhere

**Context.** Archiving World Capitals in the admin hid it on the server at once, but the phone
kept showing it on Home until a pull-to-refresh (tabs stay mounted, so nothing reloaded them),
and a game of it in progress could still be continued.

**Decision.** Server: removing a quiz (admin *Archive*, or its status taken back from
published) sends the catalog signal `quizzes_removed`; the games app ends that quiz's unfinished
games as `cancelled` in the same transaction (the catalog never imports games). Client: catalog
screens refetch out-of-date data (older than 30 s) whenever they come into view, and the moment
any request finds a quiz gone (404), it is removed from every cached shelf and list and those
are reloaded. Finished games stay in the player's history.

**Consequences.** A removed quiz vanishes as soon as the app touches the server again; an app
left open on Home without any interaction keeps its last view until refreshed (live push
invalidation can come with realtime features).

## ADR-0030 — Live rooms: seats over REST, 6-digit codes, the host owns the room

**Context (Phase 4).** Players must create a room, share a code, join without an account, wait
in a lobby and start together; the master plan leaves the details open.

**Decision.** A live room is a `GameSession` (`kind = live`) like a solo game, with the quiz's
questions copied in when it opens. Hosting (`POST /api/games/live/`) and joining
(`POST /api/games/join/`) are REST calls that return a player token (ADR-0026). Codes are 6
random digits, unique among open rooms through a partial unique constraint, retried on
collision and released when the room ends. Rooms hold up to 20 players and need 2 (or the mode
minimum) to start; joining only in the lobby; names unique per room ignoring case; a lobby
older than 12 hours is closed when someone tries to join it. Only the host starts. The host
leaving closes the room; a host who merely disconnects stays host.

**Consequences.** Joining works the same for guests and accounts, with status codes and stable
error codes; joining is rate-limited (20/min) so codes cannot be guessed quickly. 10⁶ codes are
plenty for open rooms at this scale. A host who disappears without leaving keeps an abandoned
lobby open until it expires — host grace period and transfer are revisited with live questions.

## ADR-0031 — Game socket: auth in the first message, full state after every change

**Context.** The planned event registry had separate lobby events (`lobby.updated`,
`player.joined`, `player.left`, `game.countdown`) and a `game.start` socket command. Deltas need
ordering, replay after reconnect and per-player filtering in every event.

**Decision.** `/ws/games/<id>/` accepts the connection and expects `game.auth {token}` as the
first message (tokens never appear in URLs or access logs; 10 s limit). After every committed
change the room's channel group gets a `game.changed` notice and each socket sends its own
player the complete state as that player may see it (`game.state_sync`, the same object as the
REST read). Commands that change the room (start, leave) stay on REST; the socket carries
state, presence and a heartbeat. The lobby events above are superseded.

**Consequences.** One code path builds what a player sees (no leaking answers through a
broadcast); reconnecting is just authenticating again; out-of-order messages are harmless
because clients keep the highest `seq`. Each change costs one small database read per
connected player — fine for rooms of ≤ 20. Phase 5 may add small events (e.g. answer counts)
where full syncs would be too frequent.

## ADR-0032 — Channel layer Redis sockets must outlast the blocking receive

**Context.** With redis-py 8 a live room socket closed with 1011 about 20 s after connecting.
redis-py 8 sets a 5 s default socket timeout; channels-redis waits for messages with a
blocking `BZPOPMIN` of 5 s on the same connection, so an idle consumer's read timed out just
before Redis answered, the receive loop crashed and Channels closed the socket.

**Decision.** The channel layer's async Redis connections use `socket_timeout = 15 s` (connect
timeout stays 5 s), in `config/redis_options.py`. A regression test keeps an idle consumer
waiting past the blocking receive, and another proves a shorter timeout fails.

**Consequences.** Long-lived sockets stay open while idle. Dead Redis connections are still
detected by health checks and retries; a crashed consumer still marks its player offline
(`GameConsumer.__call__` cleans up in `finally`).

## ADR-0033 — Browser players hold their seat per tab

**Context.** The Phase 4 gate needs three participants; the web app had no game screens, and
web sign-in (ADR-0010) is not built yet.

**Decision.** The web app gets `/join` (`?code=` prefill) and `/room/[id]`, using the same REST
and socket protocol as the phone. The player token is kept in that tab's `sessionStorage`, so
each tab is its own player, a reload keeps the seat and closing the tab leaves no credential
behind. The room page is `noindex`.

**Consequences.** Anyone can test or play from a laptop without installing the app; a browser
seat cannot move to another tab or device (joining again takes a new seat).

## ADR-0034 — Live play: deadlines in the database, sockets as the timer

**Context (Phase 5).** Questions must start, end and move on at the same moment for everyone,
also when the host disappears, without trusting device clocks and without adding a scheduler
process (Celery/cron) to the modular monolith. The planned per-event registry
(`question.started`, `answer.locked`, `question.ended`, `results.ready`,
`leaderboard.updated`, `game.finished`) would need each event filtered per player.

**Decision.** Every phase of a live room has a deadline stored with the session
(`phase_ends_at`) or its question (`ends_at` + 750 ms answer grace). `live.advance_due`
performs whatever is due under the row lock; every request and every authenticating socket
calls it first. Each connected consumer schedules a wake-up just after the next deadline and
calls it too — the first one moves the room on, the others find nothing due. Phases: countdown
3 s, question (its time limit, starting when opened), reveal 6 s, leaderboard 5 s; the last
reveal finishes the game. The host may end a reveal or leaderboard early (`next {after,
phase}`, idempotent). Answers stay on REST; a question ends once every connected player has
answered. All of it reaches clients as `game.state_sync` (ADR-0031): each socket builds its own
player's view; bursts of changes are merged per socket. The separate events above are
superseded.

**Consequences.** One process type, no lost or duplicated transitions (the database decides),
correct after restarts (deadlines survive; sockets reconnect and catch up). A room with nobody
connected doesn't move until someone returns — then each phase starts from that moment.
Up to ~20 players × one state read per change is cheap at this size; if rooms grow much
larger, add small delta events for the answered count.

## ADR-0035 — Presence by heartbeat, one row per socket

**Context.** The Phase 4 counter of open sockets per player stayed "online" when the server
process stopped without running disconnect handlers (e.g. `runserver` reloading) — and live
play now uses presence to decide when everyone has answered.

**Decision.** `GameConnection` holds one row per authenticated socket with `last_seen_at`,
refreshed by each `game.ping` (clients: every 20 s, and the web client once right after
connecting). A player is online while a row is fresher than 45 s. Closing a socket deletes its
row; any heartbeat in the room deletes expired rows and announces the change; a socket whose
row expired re-creates it with its next ping.

**Consequences.** Presence heals itself after crashes and restarts within ~45 s while anyone
in the room is connected. A client must miss two heartbeats to count as gone; a phone that
backgrounds the app closes its socket and is offline at once.

## ADR-0036 — The host: playing phone or shared screen; the game never waits for them

**Context.** The master plan asks for a defined host-disconnect behaviour (reconnect window,
then transfer or a clean end — the simplest reliable option first) and for a host web screen
in the Phase 5 test (host web + phones).

**Decision.** Hosting takes `plays` (default true). A phone host plays like everyone else. The
web `/host` page hosts with `plays=false`: a shared screen that runs the room, is not listed
among players, never answers and gets no personal result. Because the room moves on by its
deadlines (ADR-0034), a host who disconnects mid-game stops nothing; they can come back with
their token at any time. Only *leaving* (Close room) ends the room for everyone. In the lobby
the room waits for an offline host (players see a notice and may leave); a lobby is closed
after 12 hours.

**Consequences.** No host transfer or grace timer is needed for a game to finish. A host who
vanishes in the lobby keeps the room open until the players leave or it expires — acceptable
for now; transfer can be added when hosts have more powers than starting and skipping.

## ADR-0037 — Opinion games: engines say whether they score; reveals show who chose what

**Context (Phase 6).** This or That has no right answers. The master plan asks for
percentages, player counts and "player distribution", and for one game-mode architecture
instead of separate implementations.

**Decision.** Engines declare `scored`. The `OpinionEngine` accepts any option, scores 0 and
reveals no correct option; This or That uses it (Would You Rather will too). Unscored modes skip
the leaderboard phase and have no standings. Every reveal carries whole percentages adding up
to 100; opinion reveals also list each option's voters and the majority option, because seeing
who chose what is the game. At the end, opinion games report group results (each split, most
united/divided question, the most alike pair) and each player's own numbers instead of a
ranking. Clients pick layouts from `scored` and `question.type`.

**Consequences.** New opinion modes reuse the same cycle, payloads and screens; votes are
visible to the room after each question (players should know this — the lobby could say so
later); per-player agreement is computed at the end from the stored answers (cheap for ≤ 20
players × 50 questions).
