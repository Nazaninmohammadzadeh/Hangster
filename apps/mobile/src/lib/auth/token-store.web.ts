/**
 * Web variant for the developer-only Expo web preview: expo-secure-store has no
 * web implementation, and secrets must not go to localStorage, so the session
 * lives in memory and ends on reload.
 */

import type { Me } from '@/lib/api/auth';

let refreshToken: string | null = null;
let cachedUser: Me | null = null;

export const tokenStore = {
  async getRefreshToken(): Promise<string | null> {
    return refreshToken;
  },

  async setRefreshToken(token: string): Promise<void> {
    refreshToken = token;
  },

  async getCachedUser(): Promise<Me | null> {
    return cachedUser;
  },

  async setCachedUser(user: Me): Promise<void> {
    cachedUser = user;
  },

  async clear(): Promise<void> {
    refreshToken = null;
    cachedUser = null;
  },
};
