/**
 * Runtime configuration: backend URLs and app variant.
 *
 * Only `EXPO_PUBLIC_*` variables reach the app bundle, and they are public by
 * definition — never put secrets in them.
 */

import Constants from 'expo-constants';
import { Platform } from 'react-native';

export type AppVariant = 'development' | 'preview' | 'production';

/** Port of the Django dev server (`manage.py runserver 0.0.0.0:8000`). */
export const BACKEND_DEV_PORT = 8000;

type ResolveApiUrlInput = {
  /** EXPO_PUBLIC_API_URL, when provided it always wins. */
  envUrl?: string;
  /** Metro dev server address, e.g. "192.168.1.20:8081" (dev builds / Expo Go only). */
  hostUri?: string | null;
  /** Browser hostname when running the Expo web target. */
  webHostname?: string | null;
  isDev: boolean;
};

export function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

/** http://host → ws://host, https://host → wss://host */
export function toWebSocketUrl(httpUrl: string): string {
  return httpUrl.replace(/^http(s?):\/\//i, 'ws$1://');
}

/**
 * In development the backend runs on the same computer as Metro, so a phone
 * can reach it at the Metro host's LAN IP — no per-network configuration.
 * Release-style builds (preview/production) must set EXPO_PUBLIC_API_URL.
 */
export function resolveApiUrl({ envUrl, hostUri, webHostname, isDev }: ResolveApiUrlInput): string {
  if (envUrl) {
    return trimTrailingSlashes(envUrl);
  }
  if (isDev && hostUri) {
    const host = hostUri.split(':')[0];
    return `http://${host}:${BACKEND_DEV_PORT}`;
  }
  if (webHostname) {
    return `http://${webHostname}:${BACKEND_DEV_PORT}`;
  }
  return `http://localhost:${BACKEND_DEV_PORT}`;
}

export const APP_VARIANT: AppVariant =
  (Constants.expoConfig?.extra?.appVariant as AppVariant | undefined) ?? 'development';

export const API_URL = resolveApiUrl({
  envUrl: process.env.EXPO_PUBLIC_API_URL,
  hostUri: Constants.expoConfig?.hostUri,
  webHostname:
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.hostname : null,
  isDev: __DEV__,
});

export const WS_URL = process.env.EXPO_PUBLIC_WS_URL
  ? trimTrailingSlashes(process.env.EXPO_PUBLIC_WS_URL)
  : toWebSocketUrl(API_URL);

/** Developer diagnostics (system status card) are hidden in production builds. */
export const SHOW_DIAGNOSTICS = APP_VARIANT !== 'production';
