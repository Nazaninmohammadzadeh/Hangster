/** Game payloads for automated tests (shapes match docs/api.md). Never used by the app. */

import type { GameState, QuestionResult, RoomPlayer, Standing } from './games';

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
    scored: true,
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
    phase_ends_at: null,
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
      selected_option: null,
      answered_count: 0,
      player_count: 1,
    },
    result: null,
    reveal: null,
    standings: null,
    summary: null,
    group_results: null,
    my_results: null,
    room: null,
    players: [],
    me: { id: 'p1', is_host: false, plays: true, left: false },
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
    room: { code: '483921', max_players: 20, min_players: 2, host: { ...HOST, plays: true } },
    players: [HOST, GUEST],
    me: { id: 'p1', is_host: true, plays: true, left: false },
    ...overrides,
  });
}

/** A live room on question `number` (of 3), open for 20 s, seen by the host. */
export function liveQuestion(number = 1, overrides: Partial<GameState> = {}): GameState {
  const now = Date.now();
  const base = lobbyGame();
  return {
    ...base,
    state: 'question_active',
    seq: 10 + number * 3,
    question_number: number,
    question_count: 3,
    question: {
      number,
      type: 'multiple_choice',
      text: `Question ${number}?`,
      image_url: '',
      time_limit_seconds: 20,
      points: 1000,
      options: OPTIONS,
      started_at: iso(now),
      ends_at: iso(now + 20_000),
      selected_option: null,
      answered_count: 0,
      player_count: 2,
    },
    ...overrides,
  };
}

/** The reveal after a live question: the host answered `selected` (o1 is right). */
export function liveReveal(game: GameState, selected: string | null, points: number): GameState {
  const question = game.question!;
  const outcome = selected === null ? 'timeout' : selected === 'o1' ? 'correct' : 'wrong';
  return {
    ...game,
    state: 'question_ended',
    seq: game.seq + 1,
    score: game.score + points,
    phase_ends_at: iso(Date.now() + 6_000),
    question: { ...question, selected_option: selected, answered_count: 2 },
    result: { outcome, selected_option: selected, correct_option: 'o1', points, explanation: '' },
    reveal: {
      correct_option: 'o1',
      explanation: '',
      distribution: [
        { option_id: 'o1', count: 1, percent: 50 },
        { option_id: 'o2', count: 1, percent: 50 },
        { option_id: 'o3', count: 0, percent: 0 },
        { option_id: 'o4', count: 0, percent: 0 },
      ],
      majority_option: null,
    },
  };
}

export const STANDINGS: Standing[] = [
  { id: 'p2', nickname: 'Ali', avatar: GUEST.avatar, score: 1830, delta: 950, rank: 1 },
  { id: 'p1', nickname: 'Naz', avatar: HOST.avatar, score: 820, delta: 0, rank: 2 },
];

export function liveLeaderboard(game: GameState): GameState {
  return {
    ...game,
    state: 'leaderboard',
    seq: game.seq + 1,
    phase_ends_at: iso(Date.now() + 5_000),
    question: null,
    result: null,
    reveal: null,
    standings: STANDINGS,
  };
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
      selected_option: null,
      answered_count: 0,
      player_count: 1,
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

const CHOICES = [
  { id: 'c1', text: 'Pizza' },
  { id: 'c2', text: 'Burger' },
];

/** This or That, question `number` of 3, open for 10 s, seen by the host (who plays). */
export function voteQuestion(number = 1, overrides: Partial<GameState> = {}): GameState {
  const now = Date.now();
  return liveQuestion(number, {
    mode: 'this_or_that',
    scored: false,
    question: {
      number,
      type: 'this_or_that',
      text: 'Pizza or burger?',
      image_url: '',
      time_limit_seconds: 10,
      points: 0,
      options: CHOICES,
      started_at: iso(now),
      ends_at: iso(now + 10_000),
      selected_option: null,
      answered_count: 0,
      player_count: 3,
    },
    ...overrides,
  });
}

/** The split after a vote: Pizza 2 (Naz, Ali), Burger 1 (Sara); `selected` is the host's. */
export function voteReveal(selected: string | null, majority: string | null = 'c1'): GameState {
  const game = voteQuestion(1);
  return {
    ...game,
    state: 'question_ended',
    seq: game.seq + 1,
    phase_ends_at: iso(Date.now() + 6_000),
    question: { ...game.question!, selected_option: selected, answered_count: 3 },
    result: {
      outcome: selected ? 'voted' : 'timeout',
      selected_option: selected,
      correct_option: null,
      points: 0,
      explanation: '',
    },
    reveal: {
      correct_option: null,
      explanation: '',
      majority_option: majority,
      distribution: [
        {
          option_id: 'c1',
          count: 2,
          percent: 67,
          voters: [
            { id: HOST.id, nickname: HOST.nickname, avatar: HOST.avatar },
            { id: GUEST.id, nickname: GUEST.nickname, avatar: GUEST.avatar },
          ],
        },
        {
          option_id: 'c2',
          count: 1,
          percent: 33,
          voters: [{ id: 'p3', nickname: 'Sara', avatar: GUEST.avatar }],
        },
      ],
    },
  };
}
