/** Game payloads for automated tests (shapes match docs/api.md). Never used by the app. */

import type { GameState, QuestionResult, RoomPlayer } from './games';

const iso = (ms: number) => new Date(ms).toISOString();

export const OPTIONS = [
  { id: 'o1', text: 'Tokyo' },
  { id: 'o2', text: 'Kyoto' },
  { id: 'o3', text: 'Osaka' },
  { id: 'o4', text: 'Nara' },
];

/** Question 1 of 2 just opened: 20 s on the device clock. */
export function activeGame(overrides: Partial<GameState> = {}): GameState {
  const now = Date.now();
  return {
    id: 'g1',
    kind: 'solo',
    mode: 'classic_quiz',
    state: 'question_active',
    seq: 1,
    quiz: {
      slug: 'world-capitals',
      title: 'World Capitals',
      cover: { emoji: '🗺️', color: '#0EA5E9', image_url: '' },
      category: { slug: 'geography', name: 'Geography', emoji: '🌍', color: '#0EA5E9' },
    },
    question_count: 2,
    question_number: 1,
    score: 0,
    correct_count: 0,
    started_at: iso(now),
    finished_at: null,
    server_time: iso(now),
    question: {
      number: 1,
      type: 'multiple_choice',
      text: 'What is the capital of Japan?',
      image_url: '',
      time_limit_seconds: 20,
      points: 1000,
      options: OPTIONS,
      started_at: iso(now),
      ends_at: iso(now + 20_000),
    },
    result: null,
    summary: null,
    room: null,
    players: [],
    me: { id: 'p1', is_host: false, left: false },
    ...overrides,
  };
}

export const HOST: RoomPlayer = {
  id: 'p1',
  nickname: 'Naz',
  avatar: { key: 'owl', emoji: '🦉', color: '#78716C' },
  is_host: true,
  online: true,
};

export const GUEST: RoomPlayer = {
  id: 'p2',
  nickname: 'Ali',
  avatar: { key: 'fox', emoji: '🦊', color: '#F97316' },
  is_host: false,
  online: false,
};

/** A live room waiting in its lobby, seen by its host (pass `me` to see it as the guest). */
export function lobbyGame(overrides: Partial<GameState> = {}): GameState {
  return activeGame({
    id: 'room1',
    kind: 'live',
    state: 'lobby',
    seq: 3,
    question_number: 0,
    question_count: 10,
    question: null,
    room: { code: '483921', max_players: 20, min_players: 2, countdown_ends_at: null },
    players: [HOST, GUEST],
    me: { id: 'p1', is_host: true, left: false },
    ...overrides,
  });
}

export function endedGame(
  game: GameState,
  result: Partial<QuestionResult> & Pick<QuestionResult, 'outcome'>,
): GameState {
  const points = result.points ?? 0;
  return {
    ...game,
    state: 'question_ended',
    seq: game.seq + 1,
    score: game.score + points,
    correct_count: game.correct_count + (result.outcome === 'correct' ? 1 : 0),
    result: {
      selected_option: null,
      correct_option: 'o1',
      points,
      explanation: '',
      ...result,
    },
  };
}

export function secondQuestion(game: GameState): GameState {
  const now = Date.now();
  return {
    ...game,
    state: 'question_active',
    seq: game.seq + 1,
    question_number: 2,
    result: null,
    question: {
      number: 2,
      type: 'multiple_choice',
      text: 'What is the capital of Canada?',
      image_url: '',
      time_limit_seconds: 20,
      points: 1000,
      options: [
        { id: 'c1', text: 'Ottawa' },
        { id: 'c2', text: 'Toronto' },
      ],
      started_at: iso(now),
      ends_at: iso(now + 20_000),
    },
  };
}

export function finishedGame(game: GameState): GameState {
  return {
    ...game,
    state: 'finished',
    seq: game.seq + 1,
    question: null,
    result: null,
    finished_at: iso(Date.now()),
    summary: {
      score: 875,
      correct_count: 1,
      question_count: 2,
      duration_seconds: 35,
      questions: [
        {
          number: 1,
          text: 'What is the capital of Japan?',
          options: OPTIONS,
          outcome: 'correct',
          selected_option: 'o1',
          correct_option: 'o1',
          points: 875,
          explanation: '',
        },
        {
          number: 2,
          text: 'What is the capital of Canada?',
          options: [
            { id: 'c1', text: 'Ottawa' },
            { id: 'c2', text: 'Toronto' },
          ],
          outcome: 'wrong',
          selected_option: 'c2',
          correct_option: 'c1',
          points: 0,
          explanation: 'Toronto is bigger, Ottawa is the capital.',
        },
      ],
    },
  };
}
