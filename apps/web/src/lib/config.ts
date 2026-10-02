/**
 * Backend URLs for the web app.
 *
 * NEXT_PUBLIC_* values are inlined at build time and are public — never put
 * secrets in them. When NEXT_PUBLIC_API_URL is not set, the browser talks to
 * port 8000 on the host it loaded the page from, so a phone opening
 * http://<LAN-IP>:3000 reaches the backend at http://<LAN-IP>:8000.
 */

export const BACKEND_DEV_PORT = 8000;

export type AppEnvironment = 'development' | 'preview' | 'production';

export function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

/** http://host → ws://host, https://host → wss://host */
export function toWebSocketUrl(httpUrl: string): string {
  return httpUrl.replace(/^http(s?):\/\//i, 'ws$1://');
}

export function resolveApiUrl(
  envUrl: string | undefined,
  location?: Pick<Location, 'protocol' | 'hostname'>,
): string {
  if (envUrl) {
    return trimTrailingSlashes(envUrl);
  }
  if (location) {
    return `${location.protocol}//${location.hostname}:${BACKEND_DEV_PORT}`;
  }
  return `http://localhost:${BACKEND_DEV_PORT}`;
}

/** Browser-side API base URL (call from client components / effects only). */
export function getApiUrl(): string {
  return resolveApiUrl(
    process.env.NEXT_PUBLIC_API_URL,
    typeof window === 'undefined' ? undefined : window.location,
  );
}

export function getWsUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_WS_URL;
  return explicit ? trimTrailingSlashes(explicit) : toWebSocketUrl(getApiUrl());
}

export const APP_ENV: AppEnvironment =
  (process.env.NEXT_PUBLIC_APP_ENV as AppEnvironment | undefined) ?? 'development';

/** Developer diagnostics are hidden in production. */
export const SHOW_DIAGNOSTICS = APP_ENV !== 'production';
