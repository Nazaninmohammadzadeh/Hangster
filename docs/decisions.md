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
