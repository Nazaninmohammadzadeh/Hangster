/**
 * Persistent session storage in the OS keystore (Android Keystore / iOS Keychain)
 * via expo-secure-store. Only the refresh token and a cached copy of the user's
 * own profile (for offline start-up) are stored; the access token stays in memory.
 */

import * as SecureStore from 'expo-secure-store';

import type { Me } from '@/lib/api/auth';

const REFRESH_TOKEN_KEY = 'hangster.auth.refresh';
const USER_KEY = 'hangster.auth.user';

export const tokenStore = {
  getRefreshToken(): Promise<string | null> {
    return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  },

  setRefreshToken(token: string): Promise<void> {
    return SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  },

  async getCachedUser(): Promise<Me | null> {
    const raw = await SecureStore.getItemAsync(USER_KEY);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as Me;
    } catch {
      return null;
    }
  },

  setCachedUser(user: Me): Promise<void> {
    return SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
  },

  async clear(): Promise<void> {
    await Promise.all([
      SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
      SecureStore.deleteItemAsync(USER_KEY),
    ]);
  },
};
