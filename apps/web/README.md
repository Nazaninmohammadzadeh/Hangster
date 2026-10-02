# Hangster web (Next.js)

Next.js 16 (App Router, React 19.2, Tailwind CSS 4, next-intl). Purposes: host / TV display
screen, browser join page, and SEO discovery pages (built in later phases). Phase 0 ships
the landing page with live backend diagnostics. See the [root README](../../README.md).

## Commands

```bash
npm install                 # once
npm run dev                 # http://localhost:3000 (also reachable on your LAN IP)
npm run build && npm start  # production build
npm run lint                # ESLint (next core-web-vitals + TS) + Prettier
npm run typecheck           # next typegen && tsc --noEmit
npm run test:e2e:install    # once per machine: Playwright Chromium
npm run test:e2e            # Playwright (builds and serves on :3100, mocks the backend)
```

## Backend URL

The browser calls the Django backend directly. With `NEXT_PUBLIC_API_URL` unset, it uses port
8000 on the host the page was loaded from — `localhost:8000` on this computer,
`<LAN-IP>:8000` from a phone. `NEXT_PUBLIC_*` values are inlined at build time and are public;
never put secrets in them. See `.env.example`.

## Notes

- `allowedDevOrigins` in `next.config.ts` lets LAN devices load the dev server.
- `swc-native-cache.ts` keeps the `@swc/core` native cache inside `node_modules/.cache`; this
  avoids `ERR_SWC_NATIVE_CACHE` on machines whose `%LOCALAPPDATA%` ACL is shared with a sandbox.
- UI strings live in `messages/en.json` (next-intl); no hardcoded user-facing text.
