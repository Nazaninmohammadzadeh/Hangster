/**
 * Live rooms from the browser (docs/api.md → Games): join with a code and play, or host a
 * game on this screen (a shared screen runs the game without playing itself).
 *
 * The player token is kept in sessionStorage: one seat per browser tab (so several tabs
 * can be several players while testing), gone when the tab closes, never in a URL.
 */

import { getApiUrl } from '@/lib/config';
import { serverClock } from '@/lib/server-clock';

export type Avatar = { key: string; emoji: string; color: string };

export type RoomPlayer = {
  id: string;
  nickname: string;
  avatar: Avatar;
  is_host: boolean;
  online: boolean;
};

export type GameOption = { id: string; text: string };

export type GameQuestion = {
  number: number;
  type: string;
  text: string;
  image_url: string;
  time_limit_seconds: number;
  points: number;
  options: GameOption[];
  started_at: string;
  ends_at: string;
  /** This player's own choice; nobody sees anyone else's before the question ends. */
  selected_option: string | null;
  answered_count: number;
  player_count: number;
};

export type QuestionResult = {
  /** `voted`: an opinion game (no right answer). */
  outcome: 'correct' | 'wrong' | 'timeout' | 'voted';
  selected_option: string | null;
  /** Null in opinion games. */
  correct_option: string | null;
  points: number;
  explanation: string;
};

export type Voter = { id: string; nickname: string; avatar: Avatar };

export type Reveal = {
  /** Null in opinion games. */
  correct_option: string | null;
  explanation: string;
  /** `percent` adds up to 100; `voters` only in opinion games. */
  distribution: { option_id: string; count: number; percent: number; voters?: Voter[] }[];
  /** Opinion games: the option most chose (null on a tie). */
  majority_option: string | null;
};

export type GroupResults = {
  questions: {
    number: number;
    text: string;
    options: { id: string; text: string; count: number; percent: number }[];
    majority_option: string | null;
    selected_option: string | null;
  }[];
  most_united: number | null;
  most_divisive: number | null;
  best_pair: { players: Voter[]; same: number; of: number } | null;
};

export type MyResults = {
  question_count: number;
  votes: number;
  with_majority: number;
  best_match: { player: Voter; same: number; of: number } | null;
};

export type Standing = {
  id: string;
  nickname: string;
  avatar: Avatar;
  score: number;
  delta: number;
  rank: number;
};

export type SkippablePhase = 'question_ended' | 'leaderboard';

export type RoomState = {
  id: string;
  kind: 'solo' | 'live';
  mode: string;
  /** False for opinion games: no points, no leaderboard, group results at the end. */
  scored: boolean;
  state: string;
  seq: number;
  quiz: { slug: string; title: string; cover: { emoji: string; color: string } };
  question_count: number;
  question_number: number;
  score: number;
  correct_count: number;
  /** When the room moves on by itself (end of the countdown, reveal or leaderboard). */
  phase_ends_at: string | null;
  question: GameQuestion | null;
  result: QuestionResult | null;
  reveal: Reveal | null;
  standings: Standing[] | null;
  summary: { score: number; correct_count: number; question_count: number } | null;
  group_results: GroupResults | null;
  my_results: MyResults | null;
  room: {
    code: string;
    max_players: number;
    min_players: number;
    host: (RoomPlayer & { plays: boolean }) | null;
  } | null;
  players: RoomPlayer[];
  me: { id: string; is_host: boolean; plays: boolean; left: boolean };
  server_time: string;
};

/** A quiz card from the catalog (GET /api/quizzes/). */
export type QuizCard = {
  slug: string;
  title: string;
  game_mode: string;
  question_count: number;
  category: { slug: string; name: string; emoji: string; color: string };
  cover: { emoji: string; color: string };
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
  const sentAt = Date.now();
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
  // Every game state carries the server time: it calibrates the countdowns.
  const serverTime = body?.server_time ?? body?.game?.server_time;
  if (typeof serverTime === 'string') serverClock.observe(serverTime, sentAt, Date.now());
  return body as T;
}

const asPlayer = (token: string) => ({ Authorization: `Player ${token}` });

export const gamesApi = {
  listAvatars(): Promise<Avatar[]> {
    return request<Avatar[]>('/api/profiles/avatars/');
  },

  /** Quizzes that can be played in a live room (first page, most played first). */
  async liveQuizzes(): Promise<QuizCard[]> {
    const page = await request<{ results: QuizCard[] }>('/api/quizzes/?live=true');
    return page.results;
  },

  /** Run a game on this screen: the screen hosts and doesn't play. */
  hostOnScreen(quiz: string) {
    return request<{ player_token: string; game: RoomState }>('/api/games/live/', {
      method: 'POST',
      body: JSON.stringify({ quiz, plays: false }),
    });
  },

  joinRoom(code: string, nickname: string, avatar: string | null) {
    return request<{ player_token: string; game: RoomState }>('/api/games/join/', {
      method: 'POST',
      body: JSON.stringify({ code, nickname, ...(avatar ? { avatar } : {}) }),
    });
  },

  state(gameId: string, token: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/`, { headers: asPlayer(token) });
  },

  start(gameId: string, token: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/start/`, {
      method: 'POST',
      headers: asPlayer(token),
    });
  },

  answer(gameId: string, token: string, question: number, option: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/answers/`, {
      method: 'POST',
      headers: asPlayer(token),
      body: JSON.stringify({ question, option }),
    });
  },

  /** Host: end the reveal or leaderboard of question `after` now (safe to repeat). */
  skip(gameId: string, token: string, after: number, phase: SkippablePhase): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/next/`, {
      method: 'POST',
      headers: asPlayer(token),
      body: JSON.stringify({ after, phase }),
    });
  },

  leave(gameId: string, token: string): Promise<RoomState> {
    return request<RoomState>(`/api/games/${gameId}/leave/`, {
      method: 'POST',
      headers: asPlayer(token),
    });
  },
};
