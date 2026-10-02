import type { AuthResult, Me, SessionTokens } from '@/lib/api/auth';
import { ApiError, NetworkError, apiRequest } from '@/lib/api/client';

import { useAuthStore } from './auth-store';
import {
  __resetSessionForTests,
  getAccessToken,
  installApiAuth,
  refreshAccessToken,
  restoreSession,
  signIn,
  signOut,
} from './session';
import { tokenStore } from './token-store';

jest.mock('./token-store', () => {
  const memory = new Map<string, string>();
  return {
    tokenStore: {
      getRefreshToken: jest.fn(async () => memory.get('refresh') ?? null),
      setRefreshToken: jest.fn(async (token: string) => void memory.set('refresh', token)),
      getCachedUser: jest.fn(async () => {
        const raw = memory.get('user');
        return raw ? JSON.parse(raw) : null;
      }),
      setCachedUser: jest.fn(
        async (user: unknown) => void memory.set('user', JSON.stringify(user)),
      ),
      clear: jest.fn(async () => memory.clear()),
    },
  };
});

const user: Me = {
  id: 'b1c0',
  username: 'nazanin',
  email: 'nazanin@example.com',
  display_name: 'Nazanin',
  avatar: { key: 'fox', emoji: '🦊', color: '#F97316' },
  date_joined: '2026-10-02T12:00:00Z',
};

let tokenCounter = 0;
function tokens(): SessionTokens {
  tokenCounter += 1;
  return {
    access: `access-${tokenCounter}`,
    access_expires_at: '2026-10-02T12:15:00Z',
    access_expires_in: 900,
    refresh: `refresh-${tokenCounter}`,
    refresh_expires_at: '2026-11-01T12:00:00Z',
    token_type: 'Bearer',
  };
}

type Route = (body: unknown, headers: Record<string, string>) => { status: number; body?: unknown };
const routes: Record<string, Route> = {};
const originalFetch = globalThis.fetch;

function respond(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

beforeEach(async () => {
  __resetSessionForTests();
  installApiAuth();
  await tokenStore.clear();
  useAuthStore.setState({ status: 'restoring', user: null });
  for (const key of Object.keys(routes)) {
    delete routes[key];
  }
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const route = routes[path];
    if (!route) {
      throw new Error(`Unexpected request to ${path}`);
    }
    const { status, body } = route(
      init.body ? JSON.parse(String(init.body)) : undefined,
      (init.headers ?? {}) as Record<string, string>,
    );
    return respond(status, body);
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

const loginResult = (): AuthResult => ({ user, tokens: tokens() });

describe('signIn', () => {
  it('stores the refresh token securely and marks the user as signed in', async () => {
    routes['/api/auth/login/'] = () => ({ status: 200, body: loginResult() });

    await signIn('nazanin', 'secret-pass');

    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', user });
    expect(await tokenStore.getRefreshToken()).toBe('refresh-' + tokenCounter);
    expect(getAccessToken()).toBe('access-' + tokenCounter);
  });

  it('surfaces API errors and stays signed out', async () => {
    routes['/api/auth/login/'] = () => ({
      status: 401,
      body: { error: { code: 'invalid_credentials', message: 'Incorrect.' } },
    });

    await expect(signIn('nazanin', 'nope')).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect(await tokenStore.getRefreshToken()).toBeNull();
  });
});

describe('refreshAccessToken', () => {
  it('shares one request between concurrent callers (rotation-safe)', async () => {
    await tokenStore.setRefreshToken('refresh-start');
    let calls = 0;
    routes['/api/auth/refresh/'] = (body) => {
      calls += 1;
      expect(body).toEqual({ refresh: 'refresh-start' });
      return { status: 200, body: { tokens: tokens() } };
    };

    const [first, second] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);

    expect(calls).toBe(1);
    expect(first).toBe(second);
    expect(await tokenStore.getRefreshToken()).toBe('refresh-' + tokenCounter);
  });

  it('ends the session when the server rejects the refresh token', async () => {
    await tokenStore.setRefreshToken('revoked');
    useAuthStore.setState({ status: 'signedIn', user });
    routes['/api/auth/refresh/'] = () => ({
      status: 401,
      body: { error: { code: 'token_revoked', message: 'Revoked.' } },
    });

    await expect(refreshAccessToken()).resolves.toBeNull();

    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', user: null });
    expect(await tokenStore.getRefreshToken()).toBeNull();
  });

  it('keeps the session when the network is down', async () => {
    await tokenStore.setRefreshToken('still-valid');
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    await expect(refreshAccessToken()).rejects.toBeInstanceOf(NetworkError);

    expect(await tokenStore.getRefreshToken()).toBe('still-valid');
  });
});

describe('authenticated requests', () => {
  it('refresh an expired access token once and retry', async () => {
    routes['/api/auth/login/'] = () => ({ status: 200, body: loginResult() });
    await signIn('nazanin', 'secret-pass');
    const firstAccess = getAccessToken();
    routes['/api/auth/refresh/'] = () => ({ status: 200, body: { tokens: tokens() } });
    routes['/api/profiles/me/'] = (_body, headers) =>
      headers.Authorization === `Bearer ${firstAccess}`
        ? { status: 401, body: { error: { code: 'token_expired', message: 'Expired.' } } }
        : { status: 200, body: user };

    const { data } = await apiRequest<Me>('/api/profiles/me/', { auth: true });

    expect(data).toEqual(user);
    expect(getAccessToken()).not.toBe(firstAccess);
  });

  it('fail with not_authenticated when there is no session', async () => {
    await expect(apiRequest('/api/profiles/me/', { auth: true })).rejects.toMatchObject({
      status: 401,
      code: 'not_authenticated',
    });
  });
});

describe('restoreSession', () => {
  it('signs in from the stored refresh token', async () => {
    await tokenStore.setRefreshToken('stored');
    routes['/api/auth/refresh/'] = () => ({ status: 200, body: { tokens: tokens() } });
    routes['/api/profiles/me/'] = () => ({ status: 200, body: user });

    await restoreSession();

    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', user });
  });

  it('is signed out when nothing is stored', async () => {
    await restoreSession();

    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('starts offline with the cached profile instead of signing out', async () => {
    await tokenStore.setRefreshToken('stored');
    await tokenStore.setCachedUser(user);
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    await restoreSession();

    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', user });
    expect(await tokenStore.getRefreshToken()).toBe('stored');
  });
});

describe('signOut', () => {
  it('clears the device immediately and revokes the session on the server', async () => {
    routes['/api/auth/login/'] = () => ({ status: 200, body: loginResult() });
    await signIn('nazanin', 'secret-pass');
    const refresh = await tokenStore.getRefreshToken();
    let revoked: unknown;
    routes['/api/auth/logout/'] = (body) => {
      revoked = body;
      return { status: 204 };
    };

    await signOut();

    expect(revoked).toEqual({ refresh });
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', user: null });
    expect(getAccessToken()).toBeNull();
  });

  it('still signs out locally when offline', async () => {
    routes['/api/auth/login/'] = () => ({ status: 200, body: loginResult() });
    await signIn('nazanin', 'secret-pass');
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    await signOut();

    expect(useAuthStore.getState().status).toBe('signedOut');
    expect(await tokenStore.getRefreshToken()).toBeNull();
  });
});

describe('ApiError', () => {
  it('parses the error envelope', () => {
    const error = new ApiError(400, {
      error: {
        code: 'validation_error',
        message: 'Invalid input.',
        fields: { email: [{ code: 'email_taken', message: 'Taken.' }] },
      },
    });

    expect(error.code).toBe('validation_error');
    expect(error.fields.email[0].code).toBe('email_taken');
    expect(error.message).toBe('Invalid input.');
  });
});
