# Hangster mobile (Expo)

React Native app for players — Expo SDK 57 (React Native 0.86, React 19.2), Expo Router,
TanStack Query, i18next. See the [root README](../../README.md) for the whole system.

## Commands

```bash
npm install            # once
npm start              # Metro for a development build (Hangster Dev app)
npm run start:go       # Metro for Expo Go (early UI work only — see docs/decisions.md)
npm test               # Jest + React Native Testing Library
npm run lint           # ESLint (eslint-config-expo) + Prettier
npm run typecheck      # tsc --noEmit
npm run doctor         # expo-doctor: dependency / config health
```

Always add libraries with `npx expo install <pkg>` so versions match the SDK.

## Running on a physical Android phone

1. Start the backend on all interfaces: `uv run python manage.py runserver 0.0.0.0:8000`
   (from `backend/`) and allow Python through the Windows firewall on **private** networks.
2. Phone and computer on the same Wi-Fi.
3. `npm start` (development build) or `npm run start:go` (Expo Go), then scan the QR code.

In development the app finds the backend automatically: it uses the Metro host's LAN IP on
port 8000 (`src/config/env.ts`). Set `EXPO_PUBLIC_API_URL` only to override that.

USB alternative (no Wi-Fi/firewall issues):
`adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:8000 tcp:8000`, then set
`EXPO_PUBLIC_API_URL=http://localhost:8000` in `apps/mobile/.env`.

## Builds (EAS)

Profiles live in `eas.json`; `APP_VARIANT` gives each its own app id so they install side by side:

| Profile       | App name         | Application id             | Use                               |
| ------------- | ---------------- | -------------------------- | --------------------------------- |
| `development` | Hangster Dev     | `com.hangster.app.dev`     | daily development (dev client)    |
| `preview`     | Hangster Preview | `com.hangster.app.preview` | release-like QA, internal testers |
| `production`  | Hangster         | `com.hangster.app`         | store releases (AAB / IPA)        |

```bash
npx eas-cli@latest login
npx eas-cli@latest init                      # creates the EAS project (paste projectId into app.json → expo.extra.eas.projectId)
npx eas-cli@latest build -p android --profile development
```

## Structure

```
src/
  app/            routes only (Expo Router) — (tabs)/ holds the bottom tabs
  screens/        screen bodies rendered by routes
  components/     reusable UI (button, card, system-status/…)
  config/env.ts   backend URLs, app variant
  lib/            api client, realtime helpers, query client
  i18n/           i18next setup + locales/*.json (no hardcoded UI strings)
  constants/      design tokens (colors, spacing, radius, type scale)
```
