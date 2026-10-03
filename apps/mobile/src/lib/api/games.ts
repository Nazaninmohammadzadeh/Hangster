/**
 * Game sessions (docs/api.md → Games). The server owns state, timing and scores;
 * the app renders the state it receives and sends intents (answer, next, quit).
 *
 * Game requests authenticate with the player token issued when the game starts
 * (`Authorization: Player <token>`), so they never depend on the account session;
 * the signed-in owner can also open a game with the account (history).
 */

import { serverClock } from '@/lib/games/server-clock';

import type { CategoryRef, GameMode, Page, QuizCover } from './catalog';
import { apiRequest, type ApiRequestOptions } from './client';

/** `abandoned`: the player quit; `cancelled`: ended because the quiz was removed meanwhile. */
export type GameStateName =
  'question_active' | 'question_ended' | 'finished' | 'abandoned' | 'cancelled';
export type Outcome = 'correct' | 'wrong' | 'timeout';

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
};

export type QuestionResult = {
  outcome: Outcome;
  selected_option: string | null;
  correct_option: string;
  points: number;
  explanation: string;
};

export type ReviewItem = QuestionResult & { number: number; text: string; options: GameOption[] };

export type GameSummary = {
  score: number;
  correct_count: number;
  question_count: number;
  duration_seconds: number;
  questions: ReviewItem[];
};

export type GameQuizInfo = {
  slug: string;
  title: string;
  cover: QuizCover;
  category: CategoryRef;
};

export type GameState = {
  id: string;
  kind: 'solo';
  mode: GameMode;
  state: GameStateName;
  /** Grows with every server-side change: a lower seq is an older state. */
  seq: number;
  quiz: GameQuizInfo;
  question_count: number;
  question_number: number;
  score: number;
  correct_count: number;
  started_at: string;
  finished_at: string | null;
  server_time: string;
  question: GameQuestion | null;
  result: QuestionResult | null;
  summary: GameSummary | null;
};

export type GameStart = { player_token: string; game: GameState };

export type GameHistoryItem = {
  id: string;
  mode: GameMode;
  quiz: GameQuizInfo;
  score: number;
  correct_count: number;
  question_count: number;
  finished_at: string;
};

/** How a request proves it belongs to the game. */
export type GameCredential = { kind: 'player'; token: string } | { kind: 'account' };

function credentialOptions(credential: GameCredential): Partial<ApiRequestOptions> {
  return credential.kind === 'player'
    ? { headers: { Authorization: `Player ${credential.token}` } }
    : { auth: true };
}

/** Sends a game request and feeds the response's `server_time` to the server clock. */
async function gameRequest<T extends { server_time: string }>(
  path: string,
  options: ApiRequestOptions,
): Promise<T> {
  const sentAt = Date.now();
  const { data } = await apiRequest<T>(path, options);
  serverClock.observe(data.server_time, sentAt, Date.now());
  return data;
}

export const gamesApi = {
  /** Signed-in players send their account so the game lands in their history. */
  async startSolo(quizSlug: string, { signedIn }: { signedIn: boolean }): Promise<GameStart> {
    const sentAt = Date.now();
    const { data } = await apiRequest<GameStart>('/api/games/solo/', {
      method: 'POST',
      json: { quiz: quizSlug },
      auth: signedIn,
    });
    serverClock.observe(data.game.server_time, sentAt, Date.now());
    return data;
  },

  state(id: string, credential: GameCredential, signal?: AbortSignal): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/`, {
      ...credentialOptions(credential),
      signal,
    });
  },

  answer(
    id: string,
    credential: GameCredential,
    question: number,
    option: string,
  ): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/answers/`, {
      ...credentialOptions(credential),
      method: 'POST',
      json: { question, option },
    });
  },

  /** Idempotent: repeating it for the same question never skips one. */
  next(id: string, credential: GameCredential, after: number): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/next/`, {
      ...credentialOptions(credential),
      method: 'POST',
      json: { after },
    });
  },

  quit(id: string, credential: GameCredential): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/abandon/`, {
      ...credentialOptions(credential),
      method: 'POST',
    });
  },

  async history(page = 1, signal?: AbortSignal): Promise<Page<GameHistoryItem>> {
    const path = page > 1 ? `/api/games/history/?page=${page}` : '/api/games/history/';
    const { data } = await apiRequest<Page<GameHistoryItem>>(path, { auth: true, signal });
    return data;
  },
};
