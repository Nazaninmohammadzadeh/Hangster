/**
 * Game sessions (docs/api.md → Games). The server owns state, timing and scores;
 * the app renders the state it receives and sends intents (answer, next, quit).
 *
 * Game requests authenticate with the player token issued when the game starts
 * (`Authorization: Player <token>`), so they never depend on the account session;
 * the signed-in owner can also open a game with the account (history).
 */

import { serverClock } from '@/lib/games/server-clock';

import type { Avatar } from './auth';
import type { CategoryRef, GameMode, Page, QuizCover } from './catalog';
import { apiRequest, type ApiRequestOptions } from './client';

/**
 * `lobby`/`countdown`: live rooms before the first question; `leaderboard`: live rooms
 * between questions. `abandoned`: the player quit (solo) or the host closed the room.
 * `cancelled`: the quiz was removed meanwhile.
 */
export type GameStateName =
  | 'lobby'
  | 'countdown'
  | 'question_active'
  | 'question_ended'
  | 'leaderboard'
  | 'finished'
  | 'abandoned'
  | 'cancelled';

/** Live phases the host may end early. */
export type SkippablePhase = 'question_ended' | 'leaderboard';

export const OVER_STATES: readonly GameStateName[] = ['finished', 'abandoned', 'cancelled'];
/** `voted`: an opinion game (no right answer). */
export type Outcome = 'correct' | 'wrong' | 'timeout' | 'voted';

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
  /** This player's own choice (nobody sees anyone else's before the question ends). */
  selected_option: string | null;
  answered_count: number;
  player_count: number;
};

export type QuestionResult = {
  outcome: Outcome;
  selected_option: string | null;
  /** Null in opinion games. */
  correct_option: string | null;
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

export type RoomPlayer = {
  id: string;
  nickname: string;
  avatar: Avatar;
  is_host: boolean;
  /** Connected over the WebSocket right now. */
  online: boolean;
};

export type RoomInfo = {
  /** 6 digits players join with. */
  code: string;
  max_players: number;
  min_players: number;
  /** `plays: false`: the host runs the game on a shared screen and is not a player. */
  host: (RoomPlayer & { plays: boolean }) | null;
};

/** Someone in a room, as shown next to their vote. */
export type Voter = { id: string; nickname: string; avatar: Avatar };

/** Everyone may see this once a live question ended. */
export type Reveal = {
  /** Null in opinion games. */
  correct_option: string | null;
  explanation: string;
  /** `percent`: whole numbers adding up to 100; `voters`: opinion games only. */
  distribution: { option_id: string; count: number; percent: number; voters?: Voter[] }[];
  /** Opinion games: the option most chose (null on a tie). */
  majority_option: string | null;
};

/** The end of an opinion game, for everyone. */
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

/** The end of an opinion game, for one player. */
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
  /** Points of the last question. */
  delta: number;
  /** Equal scores share a rank. */
  rank: number;
};

export type GameState = {
  id: string;
  kind: 'solo' | 'live';
  mode: GameMode;
  /** False for opinion games: no points, no leaderboard, group results at the end. */
  scored: boolean;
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
  /** Live rooms: when the room moves on by itself (end of the countdown, reveal or leaderboard). */
  phase_ends_at: string | null;
  question: GameQuestion | null;
  /** This player's result once the question ended (null for a screen host). */
  result: QuestionResult | null;
  /** Live rooms, once the question ended: the answer and how the room answered. */
  reveal: Reveal | null;
  /** Live rooms: on the leaderboard and at the end. */
  standings: Standing[] | null;
  summary: GameSummary | null;
  /** Opinion games, at the end. */
  group_results: GroupResults | null;
  my_results: MyResults | null;
  /** Live rooms only (null for solo games). */
  room: RoomInfo | null;
  /** Live rooms: the players still in the room, in joining order (empty for solo games). */
  players: RoomPlayer[];
  me: { id: string; is_host: boolean; plays: boolean; left: boolean };
};

/** Name and avatar in a room; signed-in players may leave them out to use their profile's. */
export type RoomIdentity = { nickname?: string; avatar?: string };

export type GameStart = { player_token: string; game: GameState };

export type GameHistoryItem = {
  id: string;
  mode: GameMode;
  kind: 'solo' | 'live';
  /** False for opinion games: score and correct count mean nothing there. */
  scored: boolean;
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

  /** Open a live room for a quiz; the caller is its host (guests too). */
  async hostRoom(
    quizSlug: string,
    identity: RoomIdentity,
    { signedIn }: { signedIn: boolean },
  ): Promise<GameStart> {
    const sentAt = Date.now();
    const { data } = await apiRequest<GameStart>('/api/games/live/', {
      method: 'POST',
      json: { quiz: quizSlug, ...identity },
      auth: signedIn,
    });
    serverClock.observe(data.game.server_time, sentAt, Date.now());
    return data;
  },

  /** Join a room in its lobby with the 6-digit code. */
  async joinRoom(
    code: string,
    identity: RoomIdentity,
    { signedIn }: { signedIn: boolean },
  ): Promise<GameStart> {
    const sentAt = Date.now();
    const { data } = await apiRequest<GameStart>('/api/games/join/', {
      method: 'POST',
      json: { code, ...identity },
      auth: signedIn,
    });
    serverClock.observe(data.game.server_time, sentAt, Date.now());
    return data;
  },

  /** Host only; safe to repeat. */
  start(id: string, credential: GameCredential): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/start/`, {
      ...credentialOptions(credential),
      method: 'POST',
    });
  },

  /** Leave a room for good (the host leaving closes it). */
  leave(id: string, credential: GameCredential): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/leave/`, {
      ...credentialOptions(credential),
      method: 'POST',
    });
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

  /** Live rooms, host only: end the reveal or leaderboard of question `after` now (idempotent). */
  skip(
    id: string,
    credential: GameCredential,
    after: number,
    phase: SkippablePhase,
  ): Promise<GameState> {
    return gameRequest<GameState>(`/api/games/${id}/next/`, {
      ...credentialOptions(credential),
      method: 'POST',
      json: { after, phase },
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
