# Hangster — working agreement for contributors

Read [`docs/master-plan.md`](docs/master-plan.md) before starting any phase. It is the product
specification; [`docs/decisions.md`](docs/decisions.md) records where we refined it.

## Non-negotiables (from the master plan)

- One phase at a time, as a vertical slice: backend → API → realtime → mobile → web → tests →
  manual device test → fixes. Never start the next phase while a manual test gate fails.
- A phase is complete only when lint, automated tests and builds pass, the app launches, the
  manual tests in `docs/manual-test-checklist.md` are recorded as PASS, known issues are
  documented and docs are updated. End every phase with the report format of master plan §70.
- Never fake functionality (hardcoded data, fake API responses, local-only game state). Mocks
  only in automated tests or clearly-labelled seed content.
- Server-authoritative game logic: scoring, timing, state transitions live in the backend.
  Clients never use their own clock as truth and never send scores.
- No microservices/Kubernetes/Kafka/event sourcing. Modular monolith.
- Check current official docs and the installed version before using an API (Expo, Next.js and
  Django change fast; `apps/web/AGENTS.md` and `apps/mobile/AGENTS.md` have pointers).
- Do not fix realtime bugs with sleeps/timeouts. Reproduce → find the layer → fix root cause →
  regression test.

## Conventions

- Git: `phase-N/<topic>` branch, conventional commits (`feat(scope): …`), merge after the gate.
- User-facing strings only through i18n keys (mobile `src/i18n/locales`, web `messages/`).
- API JSON uses snake_case; timestamps are UTC ISO-8601 with `Z`.
- Realtime messages follow `docs/realtime-protocol.md`; add new event names there first.
- Mobile: `npx expo install` for dependencies; routes only in `src/app`.
- Backend: business logic in services/domain modules, not in views; tests with pytest.

## Commands

| Area    | Command (run in the directory)                                              |
| ------- | --------------------------------------------------------------------------- |
| infra   | `docker compose up -d` (repo root)                                          |
| backend | `uv run python manage.py runserver 0.0.0.0:8000`, `uv run pytest`, `uv run ruff check .` |
| mobile  | `npm start` / `npm run start:go`, `npm test`, `npm run lint`, `npm run typecheck` |
| web     | `npm run dev`, `npm run lint`, `npm run typecheck`, `npm run test:e2e`      |

## Environment notes (this development machine)

- Windows 11; repository path contains a space (`C:\Users\ZH PC\Hangster`) — quote paths.
- A native PostgreSQL occupies 5432, so Docker PostgreSQL is on 5433.
- The Wi-Fi profile is "Public"; Python/Node must be allowed on public networks for phones.
- Windows Firewall rules are per executable path; each Python/Node path needs its own "Allow"
  (Private and Public) for phones to connect. Never change firewall settings on the user's
  behalf — give them the steps.
