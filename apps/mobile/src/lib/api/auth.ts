import { apiRequest } from './client';

export type Avatar = { key: string; emoji: string; color: string };

/** The signed-in user's own account (GET /api/profiles/me/). */
export type Me = {
  id: string;
  username: string;
  email: string;
  display_name: string;
  avatar: Avatar;
  date_joined: string;
};

export type SessionTokens = {
  access: string;
  access_expires_at: string;
  /** Seconds of validity — measured with the device clock to avoid clock-skew issues. */
  access_expires_in: number;
  refresh: string;
  refresh_expires_at: string;
  token_type: 'Bearer';
};

export type AuthResult = { user: Me; tokens: SessionTokens };

export type RegisterInput = {
  email: string;
  username: string;
  password: string;
  display_name?: string;
};

export const authApi = {
  async register(input: RegisterInput): Promise<AuthResult> {
    const { data } = await apiRequest<AuthResult>('/api/auth/register/', {
      method: 'POST',
      json: input,
    });
    return data;
  },

  async login(identifier: string, password: string): Promise<AuthResult> {
    const { data } = await apiRequest<AuthResult>('/api/auth/login/', {
      method: 'POST',
      json: { identifier, password },
    });
    return data;
  },

  async refresh(refresh: string): Promise<SessionTokens> {
    const { data } = await apiRequest<{ tokens: SessionTokens }>('/api/auth/refresh/', {
      method: 'POST',
      json: { refresh },
    });
    return data.tokens;
  },

  async logout(refresh: string): Promise<void> {
    await apiRequest('/api/auth/logout/', { method: 'POST', json: { refresh }, timeoutMs: 5_000 });
  },

  async requestPasswordReset(email: string): Promise<void> {
    await apiRequest('/api/auth/password-reset/', { method: 'POST', json: { email } });
  },
};
