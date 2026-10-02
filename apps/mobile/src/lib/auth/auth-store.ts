import { create } from 'zustand';

import type { Me } from '@/lib/api/auth';

/**
 * - restoring: reading the stored session at start-up (splash screen is visible)
 * - signedIn:  a session exists; `user` is the account's own profile
 * - signedOut: browsing as a guest
 */
export type AuthStatus = 'restoring' | 'signedIn' | 'signedOut';

type AuthState = {
  status: AuthStatus;
  user: Me | null;
};

/** Session state only. Changes go through lib/auth/session.ts, never set directly by screens. */
export const useAuthStore = create<AuthState>()(() => ({
  status: 'restoring',
  user: null,
}));
