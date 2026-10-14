import type { Page, Route, WebSocketRoute } from '@playwright/test';

/** Game payloads and backend mocks for the room tests (shapes follow docs/api.md). */

export const GAME_ID = '8f9c2c1e-0000-4000-8000-000000000001';
export const now = () => new Date().toISOString();
const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();

export const AVATARS = {
  owl: { key: 'owl', emoji: '🦉', color: '#78716C' },
  fox: { key: 'fox', emoji: '🦊', color: '#F97316' },
};

export const players = [
  { id: 'p1', nickname: 'Naz', avatar: AVATARS.owl, is_host: true, online: true },
  { id: 'p2', nickname: 'Ali', avatar: AVATARS.fox, is_host: false, online: true },
];

export const OPTIONS = [
  { id: 'o1', text: 'Tokyo' },
  { id: 'o2', text: 'Kyoto' },
  { id: 'o3', text: 'Osaka' },
  { id: 'o4', text: 'Nara' },
];

export type QuestionFixture = {
  number: number;
  options: typeof OPTIONS;
  selected_option: string | null;
  answered_count: number;
  [field: string]: unknown;
};

export type StateFixture = {
  seq: number;
  question: QuestionFixture | null;
  [field: string]: unknown;
};

/** A room in its lobby, seen by Ali (a player; pass `me` to change who looks). */
export function roomState(overrides: Record<string, unknown> = {}): StateFixture {
  return {
    id: GAME_ID,
    kind: 'live',
    mode: 'classic_quiz',
    scored: true,
    state: 'lobby',
    seq: 3,
    quiz: {
      slug: 'world-capitals',
      title: 'World Capitals',
      cover: { emoji: '🗺️', color: '#0EA5E9' },
    },
    question_count: 3,
    question_number: 0,
    score: 0,
    correct_count: 0,
    phase_ends_at: null,
    question: null,
    result: null,
    reveal: null,
    standings: null,
    summary: null,
    group_results: null,
    my_results: null,
    room: {
      code: '483921',
      max_players: 20,
      min_players: 2,
      host: { ...players[0], plays: true },
    },
    players,
    me: { id: 'p2', is_host: false, plays: true, left: false },
    server_time: now(),
    ...overrides,
  };
}

export function questionState(
  number: number,
  overrides: Record<string, unknown> = {},
): StateFixture {
  return roomState({
    state: 'question_active',
    seq: 10 + number * 3,
    question_number: number,
    question: {
      number,
      type: 'multiple_choice',
      text: 'What is the capital of Japan?',
      image_url: '',
      time_limit_seconds: 20,
      points: 1000,
      options: OPTIONS,
      started_at: now(),
      ends_at: inMs(20_000),
      selected_option: null,
      answered_count: 0,
      player_count: 2,
    },
    ...overrides,
  });
}

export function revealState(
  selected: string | null,
  overrides: Record<string, unknown> = {},
): StateFixture {
  const base = questionState(1);
  const outcome = selected === null ? 'timeout' : selected === 'o1' ? 'correct' : 'wrong';
  return {
    ...base,
    state: 'question_ended',
    seq: base.seq + 2,
    phase_ends_at: inMs(6_000),
    question: { ...base.question!, selected_option: selected, answered_count: 2 },
    result: {
      outcome,
      selected_option: selected,
      correct_option: 'o1',
      points: outcome === 'correct' ? 950 : 0,
      explanation: 'Tokyo has been the capital since 1868.',
    },
    reveal: {
      correct_option: 'o1',
      explanation: 'Tokyo has been the capital since 1868.',
      distribution: [
        { option_id: 'o1', count: 1, percent: 50 },
        { option_id: 'o2', count: 1, percent: 50 },
        { option_id: 'o3', count: 0, percent: 0 },
        { option_id: 'o4', count: 0, percent: 0 },
      ],
      majority_option: null,
    },
    ...overrides,
  };
}

export const STANDINGS = [
  { id: 'p1', nickname: 'Naz', avatar: AVATARS.owl, score: 950, delta: 950, rank: 1 },
  { id: 'p2', nickname: 'Ali', avatar: AVATARS.fox, score: 0, delta: 0, rank: 2 },
];

export function leaderboardState(overrides: Record<string, unknown> = {}) {
  return roomState({
    state: 'leaderboard',
    seq: 20,
    question_number: 1,
    phase_ends_at: inMs(5_000),
    standings: STANDINGS,
    ...overrides,
  });
}

export const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
  body: JSON.stringify(body),
});

/** Answers a REST call; CORS preflights get an empty 200. */
export async function fulfill(route: Route, body: unknown, status = 200) {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill(json({}));
    return;
  }
  await route.fulfill(json(body, status));
}

/** The room socket: authenticates `token` and sends `first`; returns a push function. */
export async function mockRoomSocket(page: Page, token: string, first: () => unknown) {
  let server: WebSocketRoute | null = null;
  await page.routeWebSocket(`**/ws/games/${GAME_ID}/`, (socket) => {
    server = socket;
    socket.onMessage((message) => {
      const data = JSON.parse(String(message));
      if (data.type === 'game.auth' && data.payload.token === token) {
        push(first());
      } else if (data.type === 'game.auth') {
        socket.close({ code: 4401 });
      } else if (data.type === 'game.ping') {
        socket.send(
          JSON.stringify({ v: 1, type: 'game.pong', ts: now(), payload: { server_time: now() } }),
        );
      }
    });
  });
  const push = (payload: unknown) =>
    server?.send(
      JSON.stringify({
        v: 1,
        type: 'game.state_sync',
        ts: now(),
        seq: (payload as { seq: number }).seq,
        payload,
      }),
    );
  return push;
}

const CHOICES = [
  { id: 'c1', text: 'Pizza' },
  { id: 'c2', text: 'Burger' },
];

/** This or That: question `number`, open for 10 s, seen by Ali. */
export function voteState(number: number, overrides: Record<string, unknown> = {}): StateFixture {
  const base = questionState(number);
  return {
    ...base,
    mode: 'this_or_that',
    scored: false,
    question: {
      ...base.question!,
      type: 'this_or_that',
      text: 'Pizza or burger?',
      points: 0,
      time_limit_seconds: 10,
      options: CHOICES,
      ends_at: inMs(10_000),
      player_count: 3,
    },
    ...overrides,
  };
}

export function voteRevealState(
  selected: string | null,
  majority: string | null = 'c1',
): StateFixture {
  const base = voteState(1);
  return {
    ...base,
    state: 'question_ended',
    seq: base.seq + 2,
    phase_ends_at: inMs(6_000),
    question: { ...base.question!, selected_option: selected, answered_count: 3 },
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
            { id: 'p1', nickname: 'Naz', avatar: AVATARS.owl },
            { id: 'p2', nickname: 'Ali', avatar: AVATARS.fox },
          ],
        },
        {
          option_id: 'c2',
          count: 1,
          percent: 33,
          voters: [{ id: 'p3', nickname: 'Sara', avatar: AVATARS.fox }],
        },
      ],
    },
  };
}
