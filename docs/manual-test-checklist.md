# Manual test checklist

Fill in **Actual result**, **Pass/Fail** and **Notes** while testing. A phase is complete only
when every test of that phase is PASS (or explicitly accepted as BLOCKED with a reason).

Environment used for Phase 0: Windows 11 PC on Wi-Fi `192.168.1.173` (profile "Public"),
Android phone on the same Wi-Fi. Replace `192.168.1.173` with your PC's current Wi-Fi IP if it
changed (`ipconfig` → Wi-Fi → IPv4).

---

## Phase 0 — Foundation

### MT-INFRA-001 — Local infrastructure starts

| Field | Value |
| --- | --- |
| Preconditions | Docker Desktop running |
| Steps | 1. Repository root: `docker compose up -d` 2. `docker compose ps` |
| Expected result | `hangster-postgres-1` and `hangster-redis-1` are `running (healthy)`; ports `127.0.0.1:5433` and `127.0.0.1:6379` |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-INFRA-002 — Backend starts and connects to the database

| Field | Value |
| --- | --- |
| Preconditions | MT-INFRA-001 passed; `backend/.env` exists |
| Steps | 1. `cd backend` 2. `uv sync` 3. `uv run python manage.py migrate` 4. `uv run python manage.py runserver 0.0.0.0:8000` 5. If Windows Firewall asks, allow Python |
| Expected result | migrate prints `No migrations to apply.` (or applies them without error); runserver logs `Listening on TCP address 0.0.0.0:8000`; no tracebacks |
| Actual result | |
| Pass/Fail | |
| Notes | If the firewall prompt was dismissed, Windows blocks phones from port 8000 — fix via README → Troubleshooting ("Allow an app through firewall", tick Private and Public) |

### MT-INFRA-003 — Health endpoint: database, Redis, channel layer

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | Open http://localhost:8000/api/health/ in a desktop browser |
| Expected result | JSON with `"status": "ok"` and `database`, `redis`, `channel_layer` all `"ok"` with a `latency_ms`; `server_time` ends with `Z` |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-INFRA-004 — Health reports a Redis outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `docker compose stop redis` 2. Reload http://localhost:8000/api/health/ 3. `docker compose start redis` 4. Reload again (wait ~5 s) |
| Expected result | Step 2: HTTP 503, `"status": "degraded"`, `redis` and `channel_layer` = `error`, `database` = `ok`, response within ~3 s. Step 4: back to `ok` everywhere — no backend restart needed |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-INFRA-005 — Health reports a database outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `docker compose stop postgres` 2. Reload `/api/health/` 3. `docker compose start postgres` 4. Wait until healthy, reload |
| Expected result | Step 2: HTTP 503, `database` = `error`, others `ok`. Step 4: all `ok` without restarting the backend |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-INFRA-006 — Django admin (custom user model, static files)

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `uv run python manage.py createsuperuser` (in `backend/`) 2. Open http://localhost:8000/admin/ 3. Log in 4. Open **Accounts → Users** |
| Expected result | Admin is styled (CSS loads); login works; your user is listed |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-WEB-001 — Web app starts and calls the backend

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `cd apps/web` 2. `npm run dev` 3. Open http://localhost:3000 |
| Expected result | Landing page "What do you want to play tonight?"; System status shows **All systems operational**; API, Database, Redis, Channel layer, WebSocket all `✓ OK · N ms`; Clock offset a few ms; Backend `http://localhost:8000` |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-WEB-002 — Web app from a phone browser over Wi-Fi

| Field | Value |
| --- | --- |
| Preconditions | MT-WEB-001 passed; phone on the same Wi-Fi |
| Steps | On the phone's browser open http://192.168.1.173:3000 |
| Expected result | Page loads with no horizontal scrolling; System status **All systems operational**; Backend `http://192.168.1.173:8000` |
| Actual result | |
| Pass/Fail | |
| Notes | If it fails: firewall prompt for Node/Python, or router "AP/client isolation" |

### MT-WEB-003 — Web shows an outage and recovers on retry

| Field | Value |
| --- | --- |
| Preconditions | MT-WEB-001 passed |
| Steps | 1. Stop the backend (Ctrl+C) 2. Click **Check again** 3. Start the backend again 4. Click **Check again** |
| Expected result | Step 2: **Can't reach the backend**, hint with the runserver command, API ✕ Error, Database/Redis/Channel layer – Unknown, WebSocket ✕ Error. Step 4: **All systems operational** |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-MOBILE-001 — Mobile app starts on a physical Android phone

| Field | Value |
| --- | --- |
| Preconditions | Backend running; phone on the same Wi-Fi; Expo Go installed (Play Store) — or the Hangster Dev build (MT-MOBILE-005) |
| Steps | 1. `cd apps/mobile` 2. `npm run start:go` (Expo Go) — or `npm start` for the dev build 3. Scan the QR code with Expo Go (or open Hangster Dev) |
| Expected result | App opens without a red error screen; Home shows "Hey there 👋" and "What do you want to play?"; bottom tab bar with Home, Discover, Create, Games, Profile |
| Actual result | |
| Pass/Fail | |
| Notes | If Expo Go reports an incompatible SDK: connect by USB (USB debugging on) and press `a` in the Expo terminal to install the matching Expo Go |

### MT-MOBILE-002 — Mobile calls the backend over HTTP and WebSocket

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-001 passed |
| Steps | Look at the **System status** card on Home |
| Expected result | **All systems operational**; API, Database, Redis, Channel layer, WebSocket `✓ OK`; Backend `http://192.168.1.173:8000`; Clock offset within about ±1000 ms |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-MOBILE-003 — Mobile shows an outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-002 passed |
| Steps | 1. Stop the backend 2. Tap **Check again** 3. Start the backend 4. Tap **Check again** 5. Put the app in the background for 30 s and reopen it |
| Expected result | Step 2: **Can't reach the backend** with the Wi-Fi/firewall hint, API ✕, dependencies Unknown, WebSocket ✕. Step 4: all OK. Step 5: no crash; status refreshes |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-MOBILE-004 — Tabs, dark mode and accessibility basics

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-001 passed |
| Steps | 1. Tap every tab 2. Switch the phone to dark mode and back 3. Turn on TalkBack briefly and swipe through the status card |
| Expected result | Each tab shows its "Coming soon" screen (no dead buttons, no fake data); colors adapt and text stays readable in both modes; TalkBack reads rows like "Database: OK · 12 ms" and the button as "Check again, button" |
| Actual result | |
| Pass/Fail | |
| Notes | |

### MT-MOBILE-005 — Development build (EAS) installs and connects *(recommended)*

| Field | Value |
| --- | --- |
| Preconditions | Expo account; `apps/mobile` |
| Steps | 1. `npx eas-cli@latest login` 2. `npx eas-cli@latest init` — if it cannot write the dynamic config, copy the printed projectId into `app.json` → `expo.extra.eas.projectId` 3. `npx eas-cli@latest build -p android --profile development` 4. Install the APK from the build link on the phone 5. `npm start` 6. Open **Hangster Dev** and connect to the dev server (QR or URL) |
| Expected result | Build succeeds; "Hangster Dev" installs next to other apps; same results as MT-MOBILE-002 |
| Actual result | |
| Pass/Fail | |
| Notes | Uses EAS build credits on your account; may be BLOCKED if no Expo account yet. Required before Phase 1 is closed |

---

## Phase 0 result

| Field | Value |
| --- | --- |
| Tested by / date | |
| Overall | PENDING |
| Open issues | |

## Planned test IDs (later phases)

MT-LOGIN-001 Login · MT-GAME-001 Create room · MT-GAME-002 Join room · MT-GAME-003 Three-player
quiz · MT-GAME-004 Wrong answer · MT-GAME-005 Timeout · MT-GAME-006 Reconnect · MT-GAME-007 Host
leaves · MT-GAME-008 Game finishes · MT-TOO-001 This or That · MT-WOR-001 Would You Rather ·
MT-MOST-001 Most Likely To · MT-WKM-001 Who Knows Me Better · MT-COUPLE-001 Couple Match ·
MT-CREATE-001 Create quiz · MT-DISCOVER-001 Discover public quiz
