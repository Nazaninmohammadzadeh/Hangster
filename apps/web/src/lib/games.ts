/**
 * Live rooms from the browser (docs/api.md → Games): join with a code, read the state,
 * leave. Hosting and playing stay in the mobile app for now (host screen: Phase 14).
 *
 * The player token is kept in sessionStorage: one seat per browser tab (so several tabs
 * can be several players while testing), gone when the tab closes, never in a URL.
 */

import { getApiUrl } from '@/lib/config';

export type Avatar = { key: string; emoji: string; color: string };

export type RoomPlayer = {
  id: string;
  nickname: string;
  avatar: Avatar;
  is_host: boolean;
  online: boolean;
};

export type RoomState = {
  id: string;
  kind: 'solo' | 'live';
  state: string;
  seq: number;
  quiz: { slug: string; title: string; cover: { emoji: string; color: string } };
  room: {
    code: string;
    max_players: number;
    min_players: number;
    countdown_ends_at: string | null;
  } | null;
  players: RoomPlayer[];
  me: { id: string; is_host: boolean; left: boolean };
  server_time: string;
};

export type ApiError = { status: number; code: string; message: string; retryAfter?: number };

const TOKEN_KEY = (gameId: string) => `hangster.room.${gameId}`;

export const roomTokens = {
  get(gameId: string): string | null {
    try {
      return window.sessionStorage.getItem(TOKEN_KEY(gameId));
    } catch {
      return null;
    }
  },
  set(gameId: string, token: string): void {
    try {
      window.sessionStorage.setItem(TOKEN_KEY(gameId), token);
    } catch {
      // Private mode without storage: the room works until the page reloads.
    }
  },
  remove(gameId: string): void {
    try {
      window.sessionStorage.removeItem(TOKEN_KEY(gameId));
    } catch {
      // nothing to clean up
    }
  },
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      ...init,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw { status: 0, code: 'network', message: 'Network request failed' } satisfies ApiError;
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body?.error ?? {};
    throw {
      status: response.status,
      code: error.code ?? 'http_error',
      message: error.message ?? '',
      retryAfter: error.retry_after,
      fields: error.fields,
    } as ApiError;
  }
  return body as T;
}

export const gamesApi = {
  listAvatars(): Promise<Avatar[]> {
    return request<Avatar[]>('/api/profiles/avatars/');
  },

  joinRoom(code: string, nickname: string, avatar: string | null) {
    return request<{ player_token: string; game: RoomState }>('/api/games/join/', {
      method: 'POST',
      body: JSON.stringify({ code, nickname, ...(avatar ? { avatar } : {}) }),
    });
  },

  state(gameId: string, token: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/`, {
      headers: { Authorization: `Player ${token}` },
    });
  },

  leave(gameId: string, token: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/leave/`, {
      method: 'POST',
      headers: { Authorization: `Player ${token}` },
    });
  },
};
