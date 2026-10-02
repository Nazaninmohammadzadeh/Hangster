/**
 * Session lifecycle: sign in/up, restore at start-up, silent token refresh, sign out.
 *
 * - The access token lives only in memory; the refresh token in the secure store.
 * - Refresh is single-flight: concurrent 401s share one refresh request. This
 *   matters because the backend rotates refresh tokens and treats a reused one
 *   as stolen (revoking the whole session).
 * - A rejected refresh (401) ends the session; a network failure keeps it.
 */

import {
  authApi,
  type AuthResult,
  type Me,
  type RegisterInput,
  type SessionTokens,
} from '@/lib/api/auth';
import { ApiError, configureApiAuth } from '@/lib/api/client';
import { profileApi } from '@/lib/api/profile';
import { queryClient } from '@/lib/query-client';

import { useAuthStore } from './auth-store';
import { tokenStore } from './token-store';

/** Refresh slightly before expiry so requests never race the deadline. */
const EXPIRY_MARGIN_MS = 30_000;

let accessToken: { value: string; expiresAt: number } | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let restoreStarted = false;

export function getAccessToken(): string | null {
  if (accessToken && accessToken.expiresAt - Date.now() > EXPIRY_MARGIN_MS) {
    return accessToken.value;
  }
  return null;
}

export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= performRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function performRefresh(): Promise<string | null> {
  const refresh = await tokenStore.getRefreshToken();
  if (!refresh) {
    await clearLocalSession();
    return null;
  }
  try {
    const tokens = await authApi.refresh(refresh);
    await applyTokens(tokens);
    return tokens.access;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await clearLocalSession(); // revoked, expired or reused: the session is over
      return null;
    }
    throw error; // offline / server error: keep the session and try again later
  }
}

async function applyTokens(tokens: SessionTokens): Promise<void> {
  await tokenStore.setRefreshToken(tokens.refresh);
  accessToken = { value: tokens.access, expiresAt: Date.now() + tokens.access_expires_in * 1000 };
}

async function clearLocalSession(): Promise<void> {
  accessToken = null;
  await tokenStore.clear();
  queryClient.clear(); // drop every cached response that belonged to this account
  useAuthStore.setState({ status: 'signedOut', user: null });
}

async function startSession({ user, tokens }: AuthResult): Promise<Me> {
  await applyTokens(tokens);
  await tokenStore.setCachedUser(user);
  useAuthStore.setState({ status: 'signedIn', user });
  return user;
}

export async function signIn(identifier: string, password: string): Promise<Me> {
  return startSession(await authApi.login(identifier, password));
}

export async function signUp(input: RegisterInput): Promise<Me> {
  return startSession(await authApi.register(input));
}

export async function signOut(): Promise<void> {
  const refresh = await tokenStore.getRefreshToken();
  await clearLocalSession(); // the device is signed out immediately, even offline
  if (refresh) {
    try {
      await authApi.logout(refresh);
    } catch {
      // Offline: the server-side session expires on its own.
    }
  }
}

/** Called once at start-up, while the splash screen is visible. */
export async function restoreSession(): Promise<void> {
  if (restoreStarted) {
    return;
  }
  restoreStarted = true;

  if (!(await tokenStore.getRefreshToken())) {
    useAuthStore.setState({ status: 'signedOut', user: null });
    return;
  }
  const cachedUser = await tokenStore.getCachedUser();
  try {
    if (!(await refreshAccessToken())) {
      return; // the stored session was rejected and has been cleared
    }
    const me = await profileApi.getMe();
    await tokenStore.setCachedUser(me);
    useAuthStore.setState({ status: 'signedIn', user: me });
  } catch {
    // Offline or server down: start with the cached profile; requests refresh later.
    useAuthStore.setState(
      cachedUser ? { status: 'signedIn', user: cachedUser } : { status: 'signedOut', user: null },
    );
  }
}

/** Keep the store and the offline cache in sync after a profile edit. */
export async function setCurrentUser(user: Me): Promise<void> {
  await tokenStore.setCachedUser(user);
  useAuthStore.setState({ user });
}

export function installApiAuth(): void {
  configureApiAuth({ getAccessToken, refreshAccessToken });
}

/** Test helper: forget module state between tests. */
export function __resetSessionForTests(): void {
  accessToken = null;
  refreshInFlight = null;
  restoreStarted = false;
  configureApiAuth(null);
}
