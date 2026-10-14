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
| Actual result | Both containers `running (healthy)` on 127.0.0.1:5433 / 127.0.0.1:6379 (verified by agent) |
| Pass/Fail | PASS |
| Notes | |

### MT-INFRA-002 — Backend starts and connects to the database

| Field | Value |
| --- | --- |
| Preconditions | MT-INFRA-001 passed; `backend/.env` exists |
| Steps | 1. `cd backend` 2. `uv sync` 3. `uv run python manage.py migrate` 4. `uv run python manage.py runserver 0.0.0.0:8000` 5. If Windows Firewall asks, allow Python |
| Expected result | migrate prints `No migrations to apply.` (or applies them without error); runserver logs `Listening on TCP address 0.0.0.0:8000`; no tracebacks |
| Actual result | Migrations applied; Daphne listening on 0.0.0.0:8000 in the user's own terminal |
| Pass/Fail | PASS |
| Notes | If the firewall prompt was dismissed, Windows blocks phones from port 8000 — fix via README → Troubleshooting ("Allow an app through firewall", tick Private and Public) — Firewall prompt was dismissed at first and created a Block rule for the real uv Python; user switched it to Allow (Public) |

### MT-INFRA-003 — Health endpoint: database, Redis, channel layer

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | Open http://localhost:8000/api/health/ in a desktop browser |
| Expected result | JSON with `"status": "ok"` and `database`, `redis`, `channel_layer` all `"ok"` with a `latency_ms`; `server_time` ends with `Z` |
| Actual result | 200, all three checks `ok` (database ~20 ms, redis ~10 ms, channel_layer ~7 ms) (agent) |
| Pass/Fail | PASS |
| Notes | |

### MT-INFRA-004 — Health reports a Redis outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `docker compose stop redis` 2. Reload http://localhost:8000/api/health/ 3. `docker compose start redis` 4. Reload again (wait ~5 s) |
| Expected result | Step 2: HTTP 503, `"status": "degraded"`, `redis` and `channel_layer` = `error`, `database` = `ok`, response within ~3 s. Step 4: back to `ok` everywhere — no backend restart needed |
| Actual result | 503 `degraded` in 2.1 s with redis + channel_layer `error`; after start: 200 and WebSocket round trip OK without backend restart (agent) |
| Pass/Fail | PASS |
| Notes | First run exposed a bug: WebSocket consumer crashed (1011) after Redis restart. Fixed in a1a08a3 (self-healing Redis connections) + regression tests, then re-run |

### MT-INFRA-005 — Health reports a database outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `docker compose stop postgres` 2. Reload `/api/health/` 3. `docker compose start postgres` 4. Wait until healthy, reload |
| Expected result | Step 2: HTTP 503, `database` = `error`, others `ok`. Step 4: all `ok` without restarting the backend |
| Actual result | 503 with `database: error` (timed out after 3 s), redis/channel_layer ok; recovered to 200 without backend restart (agent) |
| Pass/Fail | PASS |
| Notes | Added DB `connect_timeout` (5 s) so health-check threads don't hang for the OS TCP timeout |

### MT-INFRA-006 — Django admin (custom user model, static files)

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `uv run python manage.py createsuperuser` (in `backend/`) 2. Open http://localhost:8000/admin/ 3. Log in 4. Open **Accounts → Users** |
| Expected result | Admin is styled (CSS loads); login works; your user is listed |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Optional; carried to Phase 1 (admin is covered by an automated test there) |

### MT-WEB-001 — Web app starts and calls the backend

| Field | Value |
| --- | --- |
| Preconditions | Backend running |
| Steps | 1. `cd apps/web` 2. `npm run dev` 3. Open http://localhost:3000 |
| Expected result | Landing page "What do you want to play tonight?"; System status shows **All systems operational**; API, Database, Redis, Channel layer, WebSocket all `✓ OK · N ms`; Clock offset a few ms; Backend `http://localhost:8000` |
| Actual result | Landing page + All systems operational on desktop and 375 px viewport, no overflow (agent, built-in browser) |
| Pass/Fail | PASS |
| Notes | |

### MT-WEB-002 — Web app from a phone browser over Wi-Fi

| Field | Value |
| --- | --- |
| Preconditions | MT-WEB-001 passed; phone on the same Wi-Fi |
| Steps | On the phone's browser open http://192.168.1.173:3000 |
| Expected result | Page loads with no horizontal scrolling; System status **All systems operational**; Backend `http://192.168.1.173:8000` |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | If it fails: firewall prompt for Node/Python, or router "AP/client isolation" — Carried to Phase 1 regression list |

### MT-WEB-003 — Web shows an outage and recovers on retry

| Field | Value |
| --- | --- |
| Preconditions | MT-WEB-001 passed |
| Steps | 1. Stop the backend (Ctrl+C) 2. Click **Check again** 3. Start the backend again 4. Click **Check again** |
| Expected result | Step 2: **Can't reach the backend**, hint with the runserver command, API ✕ Error, Database/Redis/Channel layer – Unknown, WebSocket ✕ Error. Step 4: **All systems operational** |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Behaviour covered by Playwright e2e `explains an unreachable backend and recovers on retry`; manual run carried to Phase 1 |

### MT-MOBILE-001 — Mobile app starts on a physical Android phone

| Field | Value |
| --- | --- |
| Preconditions | Backend running; phone on the same Wi-Fi; Expo Go installed (Play Store) — or the Hangster Dev build (MT-MOBILE-005) |
| Steps | 1. `cd apps/mobile` 2. `npm run start:go` (Expo Go) — or `npm start` for the dev build 3. Scan the QR code with Expo Go (or open Hangster Dev) |
| Expected result | App opens without a red error screen; Home shows "Hey there 👋" and "What do you want to play?"; bottom tab bar with Home, Discover, Create, Games, Profile |
| Actual result | App opened in Expo Go on the physical Android phone |
| Pass/Fail | PASS |
| Notes | If Expo Go reports an incompatible SDK: connect by USB (USB debugging on) and press `a` in the Expo terminal to install the matching Expo Go — Reported by product owner |

### MT-MOBILE-002 — Mobile calls the backend over HTTP and WebSocket

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-001 passed |
| Steps | Look at the **System status** card on Home |
| Expected result | **All systems operational**; API, Database, Redis, Channel layer, WebSocket `✓ OK`; Backend `http://192.168.1.173:8000`; Clock offset within about ±1000 ms |
| Actual result | Product owner: "everything looks OK on mobile"; backend logs show the phone (192.168.1.200) completing HTTP 200 + WebSocket round trips at 15:03 and 18:53 |
| Pass/Fail | PASS |
| Notes | |

### MT-MOBILE-003 — Mobile shows an outage and recovers

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-002 passed |
| Steps | 1. Stop the backend 2. Tap **Check again** 3. Start the backend 4. Tap **Check again** 5. Put the app in the background for 30 s and reopen it |
| Expected result | Step 2: **Can't reach the backend** with the Wi-Fi/firewall hint, API ✕, dependencies Unknown, WebSocket ✕. Step 4: all OK. Step 5: no crash; status refreshes |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Carried to Phase 1 regression list |

### MT-MOBILE-004 — Tabs, dark mode and accessibility basics

| Field | Value |
| --- | --- |
| Preconditions | MT-MOBILE-001 passed |
| Steps | 1. Tap every tab 2. Switch the phone to dark mode and back 3. Turn on TalkBack briefly and swipe through the status card |
| Expected result | Each tab shows its "Coming soon" screen (no dead buttons, no fake data); colors adapt and text stays readable in both modes; TalkBack reads rows like "Database: OK · 12 ms" and the button as "Check again, button" |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Carried to Phase 1 regression list |

### MT-MOBILE-005 — Development build (EAS) installs and connects *(recommended)*

| Field | Value |
| --- | --- |
| Preconditions | Expo account; `apps/mobile` |
| Steps | 1. `npx eas-cli@latest login` 2. `npx eas-cli@latest init` — if it cannot write the dynamic config, copy the printed projectId into `app.json` → `expo.extra.eas.projectId` 3. `npx eas-cli@latest build -p android --profile development` 4. Install the APK from the build link on the phone 5. `npm start` 6. Open **Hangster Dev** and connect to the dev server (QR or URL) |
| Expected result | Build succeeds; "Hangster Dev" installs next to other apps; same results as MT-MOBILE-002 |
| Actual result |  |
| Pass/Fail | BLOCKED |
| Notes | Uses EAS build credits on your account; may be BLOCKED if no Expo account yet. Required before Phase 1 is closed — Needs the product owner's Expo account login (`eas login`); deferred by agreement — required before Phase 1 closes |

---

## Phase 0 result

| Field | Value |
| --- | --- |
| Tested by / date | Product owner (physical Android, Expo Go) + agent (infrastructure, web), 2026-10-02 |
| Overall | ACCEPTED — core gate PASS (infra, backend, web on localhost, mobile on a physical phone over Wi-Fi). Product owner chose to proceed to Phase 1; NOT RUN items are carried into the Phase 1 regression list |
| Open issues | MT-MOBILE-005 blocked on Expo account login. Bugs found and fixed during the gate: WebSocket crash after Redis restart (a1a08a3); DB connect timeout added |

---

## Phase 1 — Auth + Profile

Run on the physical Android phone (Expo Go is fine for these flows; secure storage is included in Expo Go). Backend runs in the Terminal panel tab **backend (django)**, Metro in **expo (mobile)**.

### MT-AUTH-001 — Create an account on the phone

| Field | Value |
| --- | --- |
| Preconditions | Signed out (Profile tab shows *You're playing as a guest*) |
| Steps | 1. Profile → **Create account** 2. Enter email, username (e.g. `naz_test`), optional display name, password (8+ chars) 3. Tap **Create account** |
| Expected result | Modal closes; Profile shows avatar, display name, `@username`, email, *Member since October 2026*; Home says *Hey, &lt;name&gt; 👋* |
| Actual result | Account `@Nazanin` created from the phone (192.168.1.200) via Expo Go |
| Pass/Fail | PASS |
| Notes |  |

### MT-AUTH-002 — Form validation

| Field | Value |
| --- | --- |
| Preconditions | Create account screen open |
| Steps | 1. Tap **Create account** with empty fields 2. Username `a b`, password `short` 3. Use the email from MT-AUTH-001 with a new username and a good password 4. New email, password `password123` |
| Expected result | 1. *This field is required.* under email, username, password 2. *Use 3–20 letters…* and *Use at least 8 characters.* 3. *An account with this email already exists.* 4. *This password is too common.* — no account is created in steps 1–4 |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Not reported; server-side rules covered by automated tests. Carried to Phase 2 |

### MT-AUTH-003 — Sign out

| Field | Value |
| --- | --- |
| Preconditions | Signed in |
| Steps | Profile → **Sign out** |
| Expected result | Guest card appears immediately; backend terminal logs `POST /api/auth/logout/ 204` |
| Actual result | Phone session revoked with reason `logout` (evidence from server data) |
| Pass/Fail | PASS |
| Notes |  |

### MT-AUTH-004 — Sign in (username, email, wrong password)

| Field | Value |
| --- | --- |
| Preconditions | Signed out; account from MT-AUTH-001 |
| Steps | 1. Profile → **I already have an account** 2. Correct username, wrong password → **Sign in** 3. Username in different letter case + correct password 4. Sign out, then sign in with the email |
| Expected result | 2. Banner *Incorrect email/username or password.* 3. and 4. Signed in, back on the screen you came from |
| Actual result | Wrong-password 401s then a successful sign-in from the phone (evidence from server data) |
| Pass/Fail | PASS |
| Notes | Username-case and email variants not separately confirmed |

### MT-AUTH-005 — Session survives an app restart

| Field | Value |
| --- | --- |
| Preconditions | Signed in |
| Steps | 1. Close Expo Go completely (swipe it away from recent apps) 2. Reopen it and open the project |
| Expected result | Still signed in without seeing the sign-in screen; profile and Home greeting show your name |
| Actual result | Phone sessions were refreshed/restored (2 rotations, evidence from server data) |
| Pass/Fail | NOT CONFIRMED |
| Notes | Not explicitly reported by the tester; re-check in Phase 2 |

### MT-AUTH-006 — Silent refresh after the access token expires

| Field | Value |
| --- | --- |
| Preconditions | In `backend/.env` set `JWT_ACCESS_TOKEN_LIFETIME_SECONDS=60`, restart the backend (Ctrl+C, then `uv run python manage.py runserver 0.0.0.0:8000`) |
| Steps | 1. Sign in 2. Wait 2 minutes 3. Profile → **Edit profile** → pick another avatar → **Save changes** |
| Expected result | Save works with no sign-in prompt; backend log shows `POST /api/auth/refresh/ 200` before `PATCH /api/profiles/me/ 200` |
| Actual result | Tester set a 60 s lifetime, then removed it; refresh-token rotations recorded for the phone (evidence from server data) |
| Pass/Fail | PASS |
| Notes | Afterwards set the value back to 900 (or remove the line) and restart the backend |

### MT-AUTH-007 — Edit profile

| Field | Value |
| --- | --- |
| Preconditions | Signed in |
| Steps | 1. **Edit profile** → display name `  Night   Owl  ` + another avatar → **Save changes** 2. Edit again with an empty name |
| Expected result | 1. Profile shows *Night Owl* with the new avatar; Home greeting updated 2. *Display name can't be empty.*; nothing saved |
| Actual result | Profile changed to display name `Nazz`, avatar frog from the phone |
| Pass/Fail | PASS |
| Notes |  |

### MT-AUTH-008 — Password reset end to end

| Field | Value |
| --- | --- |
| Preconditions | Account from MT-AUTH-001; signed out on the phone |
| Steps | 1. Sign in screen → **Forgot password?** → your email → **Send reset link** 2. On the PC open the development inbox **http://localhost:8025** (Mailpit) and open the *Reset your Hangster password* email 3. Click the link (opens `http://localhost:3000/reset-password?…` in the PC browser), enter a new password twice → **Save new password** 4. On the phone sign in with the OLD password, then the NEW one 5. Open the same link again and submit |
| Expected result | 1. Confirmation *If an account uses … a reset link is on its way* 3. *Your password has been changed.* 4. Old password rejected, new one works 5. *This reset link is invalid or has expired.* |
| Actual result | Reset email delivered to Mailpit (after the Mailpit fix); new password not saved |
| Pass/Fail | PARTIAL |
| Notes | In development no email reaches a real mailbox (Gmail etc.) — every email lands in Mailpit. Real delivery needs an email provider's SMTP credentials (production; you will be asked first) — First attempt: email went to the backend console and was missed → fixed by adding Mailpit (e0311b1) and making mail failures silent (32ed3fd). Completion carried to Phase 2 |

### MT-AUTH-009 — Login rate limit

| Field | Value |
| --- | --- |
| Preconditions | Signed out |
| Steps | Submit a wrong password 11 times within one minute |
| Expected result | From the 11th try: *Too many attempts. Try again in N seconds.*; after waiting, signing in works |
| Actual result | Wrong passwords returned 401, then 429 Too Many Requests (backend log 20:12) |
| Pass/Fail | PASS |
| Notes |  |

### MT-AUTH-010 — Offline behaviour

| Field | Value |
| --- | --- |
| Preconditions | Signed in |
| Steps | 1. Turn on airplane mode 2. **Edit profile** → **Save changes** 3. Close and reopen the app while still offline 4. Turn airplane mode off, save again |
| Expected result | 2. Banner *Can't reach Hangster. Check your connection and try again.* 3. Still signed in (cached profile), no crash 4. Save succeeds |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Carried to Phase 2 |

### MT-AUTH-011 — Admin: users, profiles, sessions (replaces MT-INFRA-006)

| Field | Value |
| --- | --- |
| Preconditions | `uv run python manage.py createsuperuser` in a terminal in `backend/` |
| Steps | 1. http://localhost:8000/admin/ → log in (email or username) 2. **Users**: find the phone account, open it (profile inline) 3. **Refresh tokens**: select the phone's active session → action *Revoke selected sessions* 4. On the phone close and reopen the app |
| Expected result | 2. Display name and avatar visible 4. The phone is signed out (guest card) because its session was revoked |
| Actual result |  |
| Pass/Fail | NOT RUN |
| Notes | Carried to Phase 2 |

### Carried over from Phase 0 (regression)

| ID | Test | Pass/Fail |
| --- | --- | --- |
| MT-WEB-002 | Web from the phone browser over Wi-Fi (`http://<PC-IP>:3000`) | |
| MT-MOBILE-003 | Backend outage → *Check again* → recovery; app backgrounded 30 s | |
| MT-MOBILE-004 | Tabs, dark mode, TalkBack reads status rows and buttons | |
| MT-MOBILE-005 | EAS development build — **needs your Expo account login** (see Phase 1 report) | BLOCKED |

## Phase 1 result

| Field | Value |
| --- | --- |
| Tested by / date | Product owner on the physical Android phone (Expo Go) + agent (API, web, Expo web preview), 2026-10-02 |
| Overall | ACCEPTED — sign-up, sign-in, sign-out, silent refresh, profile edit and rate limiting verified on the phone; product owner chose to continue. NOT RUN / PARTIAL items are carried into the Phase 2 regression list |
| Open issues | MT-MOBILE-005 blocked on the Expo account login. Found and fixed during the gate: reset email invisible (Mailpit added), reset response leaked account existence on mail failure, tests depended on local `.env` |

---

## Phase 2 — Quiz data + discovery

Run on the physical Android phone in Expo Go. Backend in your own terminal
(`uv run python manage.py runserver 0.0.0.0:8000` in `backend/`), Metro in the Terminal panel tab
**expo (mobile)**. Metro was restarted for Phase 2: in Expo Go open the project again (scan the
QR code or pick it from *Recently opened*).

The catalog is already loaded on this PC. On a fresh database run, in `backend/`:
`uv run python manage.py migrate` then `uv run python manage.py seed_catalog`.

### MT-DISCOVER-001 — Home shows the real catalog

| Field | Value |
| --- | --- |
| Preconditions | Backend running, catalog seeded |
| Steps | 1. Open the app on **Home** 2. Scroll down through the screen 3. Pull down to refresh |
| Expected result | Shelves **Featured**, **Play with friends**, **Categories** (12 tiles with counts, e.g. *Party · 2 quizzes*) and **New**; cards show emoji cover, title and e.g. *Classic quiz · 10 questions*. *Trending* lists only quizzes that someone finished (numbers are never invented): on this PC World Capitals, from the agent's Phase 3 test game; on a fresh database the shelf is hidden. System status still at the bottom. Refresh shows a spinner and keeps the content |
| Actual result | Browsed and searched during the session (search and quiz pages used); not reported item by item |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-DISCOVER-002 — Browse a category

| Field | Value |
| --- | --- |
| Preconditions | MT-DISCOVER-001 |
| Steps | 1. Home → Categories → **Party** 2. Tap **Popular**, then **New** 3. Back (header arrow or Android back) |
| Expected result | 1. Screen titled *Party* with 🎉, *Icebreakers and votes for game night.*, *2 quizzes*: Would You Rather: Party Edition and This or That: Travel 2. List reloads in that order, no errors 3. Back on Home where you left it |
| Actual result | Browsed and searched during the session (search and quiz pages used); not reported item by item |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-DISCOVER-003 — Open a quiz and "start" it

| Field | Value |
| --- | --- |
| Preconditions | MT-DISCOVER-001 |
| Steps | 1. Home → Featured → **World Capitals** 2. Read the page (don't play yet) 3. Tap the **🌍 Geography** badge 4. Back twice, open **Most Likely To: Friends Edition** |
| Expected result | 1. Cover, *Classic quiz* and *🌍 Geography* badges, title, *By Hangster*, description, stats *10 Questions · ~3 min Duration · Solo or group Players* 2. **Play solo** is enabled (playing is tested in MT-SOLO-001) 3. Geography category screen 4. *12 Questions*, *3+ players*, disabled **Play with friends** with *Live games with friends are coming soon…* |
| Actual result | Browsed and searched during the session (search and quiz pages used); not reported item by item |
| Pass/Fail | NOT CONFIRMED |
| Notes | Master plan step "start quiz" is covered by MT-SOLO-001 (Phase 3) |

### MT-DISCOVER-004 — Search

| Field | Value |
| --- | --- |
| Preconditions | MT-DISCOVER-001 |
| Steps | 1. Home → tap the **Search quizzes** bar 2. Type `capital` 3. Clear with ✕, type `group` 4. Clear with ✕, type `zzzz` → tap **Clear filters** |
| Expected result | 1. Discover tab opens with the keyboard up 2. *1 quiz*: World Capitals 3. *2 quizzes*: Would You Rather: Party Edition and This or That: Food Fight (the word is only in their descriptions) 4. *No quizzes match your search.*; Clear filters empties the box and shows all *15 quizzes* |
| Actual result | Browsed and searched during the session (search and quiz pages used); not reported item by item |
| Pass/Fail | NOT CONFIRMED |
| Notes | Results update shortly after you stop typing (debounced), not on every letter |

### MT-DISCOVER-005 — Filters and order

| Field | Value |
| --- | --- |
| Preconditions | Discover tab, empty search |
| Steps | 1. Mode **This or that** 2. Additionally category **🍕 Food** 3. Order **New** 4. Mode **All** and category **All** 5. Scroll to the end of the list |
| Expected result | 1. *2 quizzes* (This or That: Travel, This or That: Food Fight) 2. *1 quiz* (Food Fight) 3. Same result, selected chips highlighted 4. *15 quizzes* 5. No duplicates, nothing missing, no error |
| Actual result | Browsed and searched during the session (search and quiz pages used); not reported item by item |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-DISCOVER-006 — Backend down and recovery

| Field | Value |
| --- | --- |
| Preconditions | App on Home |
| Steps | 1. Stop the backend (Ctrl+C in its terminal) 2. Pull Home to refresh; open Discover and search `music`; open a quiz you have not opened before 3. Start the backend again 4. Tap **Try again** on each screen |
| Expected result | 2. Home keeps its shelves and shows *Couldn't refresh. Showing what was loaded before…*; screens that need new data show *Can't reach Hangster. Check your connection and try again.* with **Try again** after at most ~10 seconds; no crash, no endless spinner 4. Content loads |
| Actual result | Error appeared, but only after 10–15 s; Home's shelves were replaced by the error |
| Pass/Fail | FAIL → FIXED (4652ec0: no retry after a timeout, loaded content kept); retest not reported |
| Notes | With the backend stopped, Windows Firewall silently drops the phone's connection, so the app waits for its 10-second request timeout (no automatic second try after a timeout since 2026-10-03). In airplane mode the message appears at once |

### MT-DISCOVER-007 — Admin: hide and republish a quiz *(recommended)*

| Field | Value |
| --- | --- |
| Preconditions | A superuser (this PC already has `Nazanin-mhz`; forgotten password: `uv run python manage.py changepassword Nazanin-mhz` in `backend/`; a new one: `uv run python manage.py createsuperuser`) |
| Steps | 1. http://localhost:8000/admin/ → **Quizzes** → tick *World Capitals* → action **Archive (hide everywhere)** → **Go** 2. On the phone pull Home to refresh, search `capital`, open the quiz from a still-open screen 3. Admin → tick World Capitals again → **Validate and publish** → **Go** |
| Expected result | 2. Search finds nothing; opening it shows *Quiz not found*, and from then on it is gone from every shelf and list. Home drops it too on pull-to-refresh or when you come back to the tab (after 30 s). A game of it in progress ends: *This quiz is no longer available, so the game was ended.*, and *Continue playing* disappears 3. *Published World Capitals.* message; it is back in the app after a refresh |
| Actual result | Archived World Capitals: search and opening it showed *Quiz not found*, but Home still showed its card |
| Pass/Fail | FAIL → FIXED (2c563bc, 67d9b2e: removed quizzes dropped from every list, lists refresh on tab focus, unfinished games end); republished by the agent afterwards |
| Notes | Validate-and-publish refuses invalid quizzes with the reason (e.g. *Add at least 3 questions.*) |

### Carried over from Phases 0–1 (regression)

| ID | Test | Pass/Fail |
| --- | --- | --- |
| MT-AUTH-002 | Sign-up form validation messages | |
| MT-AUTH-005 | Still signed in after closing and reopening Expo Go | |
| MT-AUTH-008 | Password reset: new password works, old one rejected (email in Mailpit, http://localhost:8025) | |
| MT-AUTH-010 | Offline: profile save shows the network banner, app reopens signed in | |
| MT-AUTH-011 | Admin revokes the phone's session → phone signed out | |
| MT-WEB-002 | Web from the phone browser over Wi-Fi (`http://<PC-IP>:3000`) | |
| MT-MOBILE-003 | Backend outage → *Check again* → recovery | |
| MT-MOBILE-004 | Dark mode; TalkBack reads quiz cards (*World Capitals, Classic quiz · 10 questions*) and filter chips as selected/unselected | |
| MT-MOBILE-005 | EAS development build — **needs your Expo account login** | BLOCKED |

## Phase 2 result

| Field | Value |
| --- | --- |
| Tested by / date | Product owner on the physical Android phone (Expo Go) + agent (automated suites, Expo web preview, server data), 2026-10-03 … 2026-10-09 |
| Overall | ACCEPTED together with Phase 3 — the product owner continued ("tamam sonraki adımlara devam edelim", 2026-10-09). Two failures found on the phone were fixed (MT-DISCOVER-006, -007); items not reported are carried into the Phase 4 regression list |
| Open issues | Retests of MT-DISCOVER-006/-007 after the fixes and the NOT CONFIRMED items |

---

## Phase 3 — Solo classic quiz

Run on the physical Android phone in Expo Go, together with the Phase 2 tests above (their gate
was deferred to this one). Metro was restarted for Phase 3: open the project again in Expo Go.
Timings below are server timings; the countdown on the phone follows the server clock.

### MT-SOLO-001 — Play a quiz to the end (as a guest)

| Field | Value |
| --- | --- |
| Preconditions | Signed out (Profile shows the guest card) |
| Steps | 1. Home → **World Capitals** → **Play solo** 2. Answer each question; after each one read the feedback and tap **Next question** 3. On question 10 tap **See results** 4. Scroll the summary, then **Done** |
| Expected result | 1. Full-screen game: *Question 1 of 10*, *Score 0*, a 20-second countdown bar, the question and four options A–D 2. Right answers: green ✓ on the option, *Correct!* and *+N points* (N between 500 and 1000), score goes up; wrong answers: your option marked ✕, *Not quite*, *The answer was …* 3. *Finished!* with the total points, *X of 10 correct · m:ss* and *Your answers* listing every question 4. Back on the quiz page |
| Actual result | Games started and answered on the phone (signed in as Nazanin): World Capitals, Wild Animal Facts, correct and wrong answers scored; no game played to the end on the phone |
| Pass/Fail | PARTIAL |
| Notes | The score is computed on the server; the app only shows it |

### MT-SOLO-002 — Time runs out

| Field | Value |
| --- | --- |
| Preconditions | A game in progress |
| Steps | Don't answer a question; watch the countdown |
| Expected result | The bar turns red in the last 5 seconds; at 0 the options lock and *Time's up!* appears, about a second later *The answer was …* (the server confirmed it). **Next question** continues the game |
| Actual result | Server data: a phone game question closed without an answer (timeout) |
| Pass/Fail | PASS (evidence from server data) |
| Notes |  |

### MT-SOLO-003 — Speed matters

| Field | Value |
| --- | --- |
| Preconditions | A game in progress |
| Steps | Answer one question correctly right away, and another one correctly with 2–3 seconds left |
| Expected result | The fast answer earns close to 1000 points, the slow one close to 500–600 |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-SOLO-004 — True or false

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | Discover → mode **True or false** → **True or False: Science Edition** → **Play solo**, play two questions |
| Expected result | Two options, *True* and *False*; 15-second questions; feedback as in MT-SOLO-001 |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-SOLO-005 — Leave and continue later

| Field | Value |
| --- | --- |
| Preconditions | A new game of World Capitals; answer 2 questions |
| Steps | 1. Close Expo Go completely (swipe it away) 2. Reopen the project 3. Tap **Continue playing** on Home (also shown on the Games tab) 4. Wait on a question for 30 s, press Android back, then continue again |
| Expected result | 2.–3. *Continue playing · World Capitals · Question 3 of 10*; the game opens where you left it with the same score 4. The question you left is over (*Time's up!*) — the server's clock kept running; you can go on with **Next question** |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-SOLO-006 — Quit a game

| Field | Value |
| --- | --- |
| Preconditions | A game in progress |
| Steps | Tap **✕** (top left) → *Quit this game?* → **Keep playing**; tap **✕** again → **Quit game** |
| Expected result | *Keep playing* returns to the question; *Quit game* goes back to the quiz page, and Home no longer shows *Continue playing* |
| Actual result | Server data: four phone games ended by quitting (abandoned) |
| Pass/Fail | PASS (evidence from server data) |
| Notes | A quit game is not counted as a play and not saved in the history |

### MT-SOLO-007 — History and Trending (signed in)

| Field | Value |
| --- | --- |
| Preconditions | Signed in with your account |
| Steps | 1. Play **Music Legends** to the end 2. Open the **Games** tab 3. Tap the game 4. Home → pull to refresh; open Music Legends |
| Expected result | 2. *Your games* lists Music Legends with *X/8 correct · N points* and the date/time 3. The same summary as at the end of the game 4. **Trending** now includes Music Legends; its page shows a **Plays** count |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes | As a guest, the Games tab shows *Keep your game history* instead |

### MT-SOLO-008 — Party games are not solo

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | Open **Most Likely To: Friends Edition** |
| Expected result | **Play with friends** is disabled with the note that live games are coming soon; there is no way to start it alone |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

### MT-SOLO-009 — Connection lost while answering

| Field | Value |
| --- | --- |
| Preconditions | A game in progress |
| Steps | 1. Turn on airplane mode, tap an answer 2. Turn airplane mode off within the question's time, tap **Try again** |
| Expected result | 1. *Couldn't send your answer.* with **Try again**; the app doesn't freeze 2. The answer is accepted and the result appears (if the time ran out meanwhile: *Time's up!*) |
| Actual result | Not reported by the tester |
| Pass/Fail | NOT CONFIRMED |
| Notes |  |

## Phase 3 result

| Field | Value |
| --- | --- |
| Tested by / date | Product owner on the physical Android phone (Expo Go, signed in) + agent (automated suites, a full game in the Expo web preview, server data), 2026-10-03 … 2026-10-09 |
| Overall | ACCEPTED — playing, scoring, timeouts and quitting confirmed on the phone; the product owner continued to Phase 4. Not confirmed on the phone: a game to the end, history/Trending, continue after restart, offline retry — carried into the Phase 4 regression list |
| Open issues | MT-MOBILE-005 still blocked on the Expo account login |

---

## Phase 4 — Rooms + realtime foundation (CRITICAL gate: 3 devices)

Live questions come in Phase 5; this gate proves that rooms, presence, start and reconnect are
reliable on real devices. Covers the lobby part of MT-GAME-001 (create), -002 (join), -006
(reconnect) and -007 (host leaves); those are run again with questions in Phase 5.

**Devices**

| | Device | How |
| --- | --- | --- |
| **A** | Android phone, Expo Go | the Hangster project (Metro was restarted for Phase 4 — open it again) |
| **B** | Laptop browser | http://localhost:3000/join |
| **C** | A second phone/tablet, or a second browser window on the laptop (Edge, or a Chrome incognito window) | phone: http://192.168.1.173:3000/join (Node must be allowed through the firewall, see MT-WEB-002) · laptop: http://localhost:3000/join |

Each browser **tab** is its own player. Running: Docker (database, Redis), backend, Metro and
`npm run dev` in `apps/web`.

### MT-ROOM-001 — Host a room

| Field | Value |
| --- | --- |
| Preconditions | Signed in or not |
| Steps | 1. On A: Home → **World Capitals** → **Play with friends** 2. Check the name (signed in: your profile name), choose an avatar → **Create room** 3. Tap **Share code**, then close the share sheet |
| Expected result | 1. *Host a game* sheet 2. The lobby: *Room code* with 6 digits (e.g. *483 921*), *Players 1 / 20*, your row with *Host*, *You*, *Online*; **Start game** disabled with *At least 2 players are needed to start.* 3. The Android share sheet with *Join my Hangster game! … enter 483921* |
| Actual result | Product owner: tests done, no problems (2026-10-09). Server data: rooms 330348 (host *Nazu*) and 478229 (host *Yy*) hosted from the phone |
| Pass/Fail | PASS |
| Notes | Write the code down for the next tests |

### MT-ROOM-002 — Two more players join (3 devices)

| Field | Value |
| --- | --- |
| Preconditions | MT-ROOM-001: A is in the lobby |
| Steps | 1. On B: enter the code, name **Laptop**, pick an avatar → **Join** 2. On C: the same with the name **Second** 3. Look at all three screens |
| Expected result | 1. B opens the room: the same code, *Waiting for the host to start…* 2.–3. Within about a second every device shows *Players 3 / 20* with the same three players in the same order (host first), all *Online*; A's **Start game** is enabled. B and C have no start button |
| Actual result | Product owner: tests done, no problems (2026-10-09). Server data: room 330348 had three players (*Nazu*, *pp*, *lili*) |
| Pass/Fail | PASS |
| Notes | |

### MT-ROOM-003 — Join refusals

| Field | Value |
| --- | --- |
| Preconditions | MT-ROOM-002 (room in the lobby) |
| Steps | Open a new browser tab with http://localhost:3000/join and try: 1. code **12a** 2. code **000000** with any name 3. the right code with the name **laptop** (lower case) |
| Expected result | 1. *Enter the 6-digit code.* 2. *No open room uses this code.* 3. *Someone in this room already uses this name.* — nobody new appears on A, B, C |
| Actual result | Product owner: tests done, no problems (2026-10-09) (refused joins leave no server data) |
| Pass/Fail | PASS (reported) |
| Notes | The same messages appear on the phone: Home → **Join a game** |

### MT-ROOM-004 — Presence: background, reload

| Field | Value |
| --- | --- |
| Preconditions | MT-ROOM-002 |
| Steps | 1. On A press the Android Home button, wait 10 s 2. Return to Expo Go 3. On B reload the page (F5) |
| Expected result | 1. B and C show the host *Offline* within about 2 seconds 2. *Online* again within a few seconds; the lobby on A is unchanged 3. B comes back to the same room as the same player (no duplicate *Laptop*); A and C may show *Laptop* briefly *Offline*, then *Online* |
| Actual result | Product owner: tests done, no problems (2026-10-09) |
| Pass/Fail | PASS (reported) |
| Notes | Leaving the app counts as offline, but the player keeps the seat |

### MT-ROOM-005 — Reconnect after losing the network

| Field | Value |
| --- | --- |
| Preconditions | MT-ROOM-002 |
| Steps | 1. On A turn on airplane mode 2. While A is offline, open one more browser window and join with the name **Late** 3. After about 30 s turn airplane mode off on A, keep the lobby open |
| Expected result | 1. Within about 30 s A shows *Connection lost — reconnecting…*; within about a minute B and C show the host *Offline* (the server only notices a silent network loss through its keep-alive) 2. B and C show *Late* (4 players) 3. Within about 10 s A reconnects by itself: the notice goes away, A shows *Players 4 / 20* including *Late*, and B/C show the host *Online* again — no restart or pull-to-refresh needed |
| Actual result | Product owner: tests done, no problems (2026-10-09) |
| Pass/Fail | PASS (reported) |
| Notes | Also try switching A between Wi-Fi and mobile data if mobile data can reach the PC (usually it can't — then skip) |

### MT-ROOM-006 — A player leaves

| Field | Value |
| --- | --- |
| Preconditions | MT-ROOM-005 |
| Steps | In the *Late* window: **Leave room** → confirm |
| Expected result | That window shows *You left the room.*; A, B and C drop *Late* immediately (*Players 3 / 20*) |
| Actual result | Product owner: tests done, no problems (2026-10-09). Server data: *pp* and *lili* left room 330348 |
| Pass/Fail | PASS |
| Notes | |

### MT-ROOM-007 — Start: everybody moves together

| Field | Value |
| --- | --- |
| Preconditions | 3 players in the lobby |
| Steps | 1. On A tap **Start game** 2. Watch all three screens side by side 3. Open another tab with /join and the same code |
| Expected result | 1.–2. All devices show *Starting in* 3 … 2 … 1 and switch to *The game has started!* at the same moment (within about half a second of each other), with the same players 3. *This game has already started.* |
| Actual result | Product owner: tests done, no problems (2026-10-09). Server data: both rooms reached the countdown |
| Pass/Fail | PASS |
| Notes | The device clocks don't matter: the countdown follows the server time |

### MT-ROOM-008 — The host closes the room

| Field | Value |
| --- | --- |
| Preconditions | A new room hosted on A, B joined |
| Steps | 1. On A tap **✕** → *Close this room?* → **Stay** 2. Tap **✕** → **Close room** 3. On B join again with the same code |
| Expected result | 1. Nothing changes 2. A leaves the room; B shows *The host closed the room.* within about a second 3. *No open room uses this code.* |
| Actual result | Product owner: tests done, no problems (2026-10-09). Server data: both rooms closed by their host (`abandoned`) |
| Pass/Fail | PASS |
| Notes | |

### MT-ROOM-009 — Back to the room after leaving the screen or closing the app

| Field | Value |
| --- | --- |
| Preconditions | A new room hosted on A, B joined |
| Steps | 1. On A press Android back (out of the lobby) 2. On Home tap **Back to your room** 3. Swipe Expo Go away completely, reopen the project, tap **Back to your room** again |
| Expected result | 1. Home shows *Back to your room · Room 483921*; B shows the host *Offline* 2.–3. The same lobby with the same code and players; B shows the host *Online* again |
| Actual result | Product owner: tests done, no problems (2026-10-09) |
| Pass/Fail | PASS (reported) |
| Notes | Close the room afterwards (MT-ROOM-008) |

### Carried over from Phases 0–3 (regression)

| ID | Short check | Pass/Fail |
| --- | --- | --- |
| MT-INFRA-001 | Backend, Docker, Metro running; Settings → System status all green | |
| MT-DISCOVER-006 | Backend stopped → message within ~10 s, content kept; backend back → *Check again* recovers | |
| MT-DISCOVER-007 | Admin archive → quiz gone from Home after returning to it | |
| MT-SOLO-001 | A solo game played to the end, summary shown | |
| MT-SOLO-005 | Continue a solo game after closing Expo Go | |
| MT-SOLO-007 | History and Trending after a finished game (signed in) | |
| MT-SOLO-009 | Airplane mode while answering → *Try again* works | |
| MT-MOBILE-005 | EAS development build — **needs your Expo account login** | BLOCKED |

### Known issues going into the gate

1. Presence counts open sockets per player. If the backend process is stopped or restarted
   while sockets are open (e.g. `runserver` reloading after a code change), those players can
   stay *Online*. Don't restart the backend during these tests; if it happens, open a new room.
   Heartbeat-based presence comes with host-disconnect handling in Phase 5.
2. After the countdown a room stays in `countdown` (no questions until Phase 5) and keeps its
   code until the host closes it.
3. A host who disconnects without closing keeps the room open; the lobby is only closed after
   12 hours, when someone tries to join it. Host grace period and transfer: Phase 5+.
4. Rate-limited requests (sign-in, hosting, joining…) answer 500 instead of a clear error while
   Redis is down, because the rate-limit counters live in Redis.
5. On this PC Docker Desktop's engine stopped by itself twice on 2026-10-09 (database and Redis
   gone; restarted by the agent). If the app suddenly says it can't reach Hangster, check
   Docker Desktop first.

## Phase 4 result

| Field | Value |
| --- | --- |
| Tested by / date | Product owner with the phone (Expo Go) and browsers, 2026-10-09; agent: automated suites and a real-stack browser check |
| Overall | PASS — "tamam denemeleri yaptim … bir sorun yok"; server data shows a 3-player room started and closed. Regression items were not reported one by one |
| Open issues | Known issues 1–3 are Phase 5 work (heartbeat presence, host disconnect, rooms after the countdown); 4 (500 while Redis is down) open; MT-MOBILE-005 blocked on the Expo login |

---

## Phase 5 — Classic live quiz (host screen + phones)

The whole quiz now runs live: questions on the server timer, answers, reveal, leaderboard,
final standings. The game moves on by itself; the host may skip ahead.

**Devices**

| | Device | How |
| --- | --- | --- |
| **A** | Laptop browser — the host screen | **http://192.168.1.173:3000/host** (use the Wi-Fi address, not `localhost`, so the screen shows an address phones can open) |
| **B** | Android phone, Expo Go | the Hangster project (Metro was restarted for Phase 5 — open it again) |
| **C** | A second phone/tablet, or a second browser window on the laptop | phone: http://192.168.1.173:3000/join · laptop: a new Chrome window → http://localhost:3000/join |

Running: Docker (database, Redis), backend, Metro (`apps/mobile`: `npm run start:go -- --clear`)
and `npm run dev` in `apps/web`. Times below are server times; every screen follows the server
clock.

### MT-GAME-001 — Host on the big screen

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | On A open the host page → **Host this game** on **World Capitals** |
| Expected result | A shows the room: *Join at 192.168.1.173:3000/join*, the room code in large digits, *Players 0 / 20*, **Start game** disabled with *At least 2 players are needed to start.*, the keyboard hint at the bottom |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-002 — Players join; the screen is not a player

| Field | Value |
| --- | --- |
| Preconditions | MT-GAME-001 |
| Steps | 1. On B: Home → **Join a game** → the code, name **Phone** 2. On C join with the name **Second** |
| Expected result | Both appear on A within about a second, *Online*. B's lobby says *Host runs the game on a shared screen.* and lists 2 players (the screen is not one of them). **Start game** on A is enabled |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-003 — Start and a question everyone answers

| Field | Value |
| --- | --- |
| Preconditions | MT-GAME-002 |
| Steps | 1. On A press **Space** (or click **Start game**) 2. When question 1 appears, answer it on B and on C (the right answer on B) |
| Expected result | 1. All devices count 3-2-1 together; question 1 opens on all of them at the same moment with a 20-second bar. A shows the question and four options large, plus *0 of 2 answered*; no option is marked anywhere 2. After each answer A shows *1 of 2*, then the question ends at once (no waiting for the timer). B: *Correct!* *+N points* (N between 500 and 1000, more when faster), the right option ✓, *How everyone answered* with one answer each. A shows the same distribution, the right answer in green, the explanation and *Leaderboard in 6 s* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-004 — Wrong answer

| Field | Value |
| --- | --- |
| Preconditions | During a question |
| Steps | Answer wrong on C |
| Expected result | C (after the question ends): *Not quite*, its option ✕, the right one ✓ and *The answer was …*, 0 points; the leaderboard shows C with no *+points* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-005 — Time runs out

| Field | Value |
| --- | --- |
| Preconditions | During a question |
| Steps | Answer on C only; don't touch B; watch B's bar |
| Expected result | The question waits for B (still connected). At 0 B shows *Time's up! Waiting for the results…*, then about a second later *Time's up!* with the right answer marked; A shows the reveal at the same moment |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-006 — Duplicate taps

| Field | Value |
| --- | --- |
| Preconditions | During a question |
| Steps | On B tap an answer, then quickly tap it again and tap another option |
| Expected result | Only the first tap counts: *Answer locked in. Waiting for the others…*, the other options can't be tapped; the answered count on A rises by one, not two |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-007 — Reveal, leaderboard, skipping ahead

| Field | Value |
| --- | --- |
| Preconditions | A question just ended |
| Steps | 1. Let the reveal run out 2. On the next reveal press **Enter** on A, then **Enter** again on the leaderboard |
| Expected result | 1. After 6 s all devices show the **Leaderboard** (*After question n of 10*, ranks with 🥇🥈, *+points* of the last question, *Next question in 5 s*), then the next question opens by itself 2. Each Enter moves everyone on at once (reveal → leaderboard → next question). B and C have no skip button |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-008 — Phone in the background

| Field | Value |
| --- | --- |
| Preconditions | During a question, before B answers; C has answered |
| Steps | On B press the Android Home button, wait 5 s, return to Expo Go |
| Expected result | While B is away the question ends as soon as C has answered (nobody waits for an offline player). Back in the app B shows the current phase (reveal or next question) with the right time left — no restart needed |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | If you return while the same question is still open, the bar shows the time the server says, not a fresh 20 s |

### MT-GAME-009 — Connection lost and back (reconnect, late answer)

| Field | Value |
| --- | --- |
| Preconditions | During a question |
| Steps | 1. On B answer, then turn on airplane mode for ~10 s, turn it off 2. Next question: turn on airplane mode first, tap an answer, wait until the question is over on A, turn airplane mode off (tap **Try again** if it is still shown) |
| Expected result | 1. *Connection lost — reconnecting…* while offline; afterwards B is in the current phase, its answer still marked as chosen, score unchanged 2. *Couldn't send your answer.* with **Try again**; once the network is back B shows the server's result for that question: *Time's up!*, no points, your tap not marked as an answer — a late answer never counts |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-010 — The host screen disconnects

| Field | Value |
| --- | --- |
| Preconditions | During a question |
| Steps | 1. On A reload the page (F5) 2. Later close the laptop's Wi-Fi for ~15 s, then turn it back on |
| Expected result | The game on B and C goes on without pause: questions end and move on by themselves. A comes back to the current phase of the same room after the reload, and after Wi-Fi returns (*Connection lost — reconnecting…* meanwhile) |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-011 — The game finishes

| Field | Value |
| --- | --- |
| Preconditions | Play to the end (10 questions) |
| Steps | Watch the last reveal end |
| Expected result | A: **Final results** with the standings (🥇🥈) and **Host another game**. B and C: **Final results**, *You won! 🏆* or *You finished #n*, *X points · k of 10 correct*, **Done**. Signed in on B: the Games tab lists the game; Home → Trending includes World Capitals |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-012 — The host closes the room

| Field | Value |
| --- | --- |
| Preconditions | A new room (A hosts, B and C joined), during a question |
| Steps | On A press **Esc** (or **Close room**) → confirm |
| Expected result | A goes back to the host page; B and C show *The host closed the room.* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-013 — A phone hosts and plays

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | 1. On B: World Capitals → **Play with friends** → **Create room** 2. Join with C, start on B 3. Answer on both; on the reveal tap **Show leaderboard** on B |
| Expected result | B is host and player: it answers, gets points and has the skip buttons (*Show leaderboard*, *Next question*, *See final results*); C has none |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-GAME-014 — Party games can't be played live yet

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | On B open **Most Likely To: Friends Edition** |
| Expected result | **Play with friends** is disabled with *Live games of this kind are coming soon.* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### Carried over (regression)

| ID | Short check | Pass/Fail |
| --- | --- | --- |
| MT-ROOM-003 | Wrong code / taken name are refused | |
| MT-ROOM-004 | Presence: Home button → *Offline* on others, back → *Online* | |
| MT-ROOM-009 | Back to the room from Home after closing Expo Go | |
| MT-SOLO-001 | A solo game to the end still works | |
| MT-DISCOVER-006 | Backend stopped → message, then recovery | |
| MT-MOBILE-005 | EAS development build — **needs your Expo account login** | BLOCKED |

### Known issues going into the gate

1. A room with nobody connected doesn't move on; it continues (from that moment) when someone
   comes back. Expected when everyone leaves at once.
2. Open the host page through the Wi-Fi address (http://192.168.1.173:3000/host): opened as
   `localhost`, the join address on the screen only works on the laptop. (`next dev` prints
   192.168.56.1 — that is the VirtualBox adapter, not the Wi-Fi.)
3. A browser player in a background tab may be counted offline after a while (browsers slow
   down timers in background tabs) — the room then doesn't wait for them.
4. In the lobby the room waits for an offline host (players see a notice); there is no host
   transfer yet.
5. Rate-limited requests answer 500 instead of a clear error while Redis is down.
6. No sounds or animations yet; the host screen design is functional, its polish is Phase 14.

## Phase 5 result

| Field | Value |
| --- | --- |
| Tested by / date | — (agent: automated suites and real-stack checks, 2026-10-11) |
| Overall | DEFERRED — the product owner continued without testing ("tamam devam et", 2026-10-11; the server shows no rooms played after the report). Run together with the Phase 6 gate (same devices); `phase-5/live-quiz` stays unmerged until then |
| Open issues | All MT-GAME tests NOT RUN |

---

## Phase 6 — This or That (run together with the Phase 5 tests)

Group voting without right answers: the split in percentages, who chose what, and group
results at the end. Same devices and servers as Phase 5 (A = host screen at
http://192.168.1.173:3000/host, B = phone in Expo Go — reopen the project, Metro restarted —
C = second phone or browser window). Do the Phase 5 tests (MT-GAME-…) in the same session.

### MT-TOO-001 — Host a This or That game

| Field | Value |
| --- | --- |
| Preconditions | — |
| Steps | 1. On A pick **This or That: Food Fight** → **Host this game** 2. Join with B and C 3. Start |
| Expected result | Lobby as in Phase 5. After 3-2-1 every device shows *Pizza or burger?*: on B and C two big cards *Pizza* — *or* — *Burger*, a 10-second bar, *0 of 2 voted* (the screen doesn't vote), no score anywhere; A shows both choices large |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-002 — Vote and see the split

| Field | Value |
| --- | --- |
| Preconditions | A question is open |
| Steps | Vote **Pizza** on B and **Burger** on C |
| Expected result | After each vote the count rises (*1 of 2 voted*); B shows *Voted! Waiting for the others…* and the other card can't be tapped. When both voted the question ends at once: bars grow from the left to *50%* / *50%*, each side shows the avatar of whoever chose it, B and C read *Split right down the middle!*; A shows the same split with avatars and *Next question in 6 s* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-003 — Majority and minority

| Field | Value |
| --- | --- |
| Preconditions | Next question |
| Steps | Vote the same on B and C (with three players: two the same, one different) |
| Expected result | *You're with the majority 👍* for the larger side, *You're in the minority 🦄* for the other; percentages add up to 100 (e.g. 67% / 33%) |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-004 — No vote

| Field | Value |
| --- | --- |
| Preconditions | Next question |
| Steps | Don't vote on B; vote on C |
| Expected result | At the end of the 10 seconds B shows *You didn't vote this time*; the split counts only C |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-005 — No leaderboard; skipping ahead

| Field | Value |
| --- | --- |
| Preconditions | A reveal is on screen |
| Steps | Let one reveal run out; on the next one press **Enter** on A |
| Expected result | There is never a leaderboard: after 6 s (or at once with Enter) the next question opens on every device |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-006 — Group results

| Field | Value |
| --- | --- |
| Preconditions | Play the 10 questions to the end |
| Steps | Look at A, B and C |
| Expected result | A: **Group results** — *Most alike: X & Y* (*Agreed on n of m questions*), *The group agreed most on* (the winning choice and its %), *The group was most divided on* (both choices with %), and *Every question* with its bars. B and C: the same plus *You*: *With the majority on k of n questions* and *Your best match*. Signed in on B: the Games tab lists the game as *Voted with friends · 10 questions* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-007 — Reconnect and background during a vote

| Field | Value |
| --- | --- |
| Preconditions | A question is open |
| Steps | On B vote, then press Home for 5 s and come back; next question turn on airplane mode for 10 s, then off |
| Expected result | Back in the app B shows the current phase; its vote still counts and is marked after a reconnect; while B is offline the room doesn't wait for it |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes |  |

### MT-TOO-008 — Reduced motion

| Field | Value |
| --- | --- |
| Preconditions | Android: Settings → Accessibility → Remove animations (or similar) on |
| Steps | Play one question |
| Expected result | The bars appear at their final width without growing; everything else is the same |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | Optional |

## Phase 6 result

| Field | Value |
| --- | --- |
| Tested by / date | — (agent: automated suites and a real-stack game, 2026-10-11) |
| Overall | DEFERRED — the product owner continued again without testing ("devam et", 2026-10-14; the server shows no games played since the Phase 5 report). Phases 5, 6 and 7 are now to be tested in one session; their branches stay unmerged until then |
| Open issues | All MT-GAME and MT-TOO tests NOT RUN |

---

## Phase 7 — Would You Rather (run together with Phases 5 and 6)

The same voting framework as This or That with different content: long dilemmas, two short
answers, 15 s per question. Same devices and servers as Phase 5.

### MT-WOR-001 — Question and two choices

| Field | Value |
| --- | --- |
| Preconditions | A hosts **Would You Rather: Party Edition** on the host page; B and C joined; start |
| Steps | Read the first question on every device |
| Expected result | The long dilemma is shown in full (a little smaller than other questions) on A, B and C at the same moment; B and C show two cards (*Travel forever* — *or* — *Settle in my dream country*) and a 15-second bar; A shows both choices large and *0 of 2 voted* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | |

### MT-WOR-002 — Synchronized answer

| Field | Value |
| --- | --- |
| Preconditions | Question open |
| Steps | Vote on B, then on C a few seconds later |
| Expected result | The count rises on all screens; the question ends on every device at the same moment as soon as C has voted |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | |

### MT-WOR-003 — Vote distribution and result

| Field | Value |
| --- | --- |
| Preconditions | MT-WOR-002; then a question where B and C choose the same |
| Steps | Look at the reveals |
| Expected result | Different votes: 50% / 50%, each side with its voter's avatar, *Split right down the middle!*. Same vote: 100% / 0%, *The room would rather: …* above *You're with the majority 👍*; A shows *The room would rather: …* large |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | |

### MT-WOR-004 — To the end

| Field | Value |
| --- | --- |
| Preconditions | Play all 10 questions |
| Steps | Look at the end |
| Expected result | **Group results** as in MT-TOO-006; no leaderboard at any point; the Games tab (signed in) shows *Voted with friends · 10 questions* |
| Actual result | |
| Pass/Fail | NOT RUN |
| Notes | |

## Phase 7 result

| Field | Value |
| --- | --- |
| Tested by / date | |
| Overall | NOT RUN |
| Open issues | Phases 5 and 6 (deferred) run in the same session |

## Planned test IDs (later phases)

MT-MOST-001 Most Likely To · MT-WKM-001 Who Knows Me Better · MT-COUPLE-001 Couple Match ·
MT-CREATE-001 Create quiz · MT-DISCOVER-001 Discover public quiz
