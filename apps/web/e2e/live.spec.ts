import { expect, test } from '@playwright/test';

import {
  fulfill,
  GAME_ID,
  leaderboardState,
  mockRoomSocket,
  players,
  questionState,
  revealState,
  roomState,
  STANDINGS,
} from './game-fixtures';

test.describe('play a live room in the browser', () => {
  test.beforeEach(async ({ page }) => {
    // This tab joined the room before (the seat lives in sessionStorage).
    await page.addInitScript(
      ([id]) => window.sessionStorage.setItem(`hangster.room.${id}`, 'tab-token'),
      [GAME_ID],
    );
  });

  test('answers, sees the reveal, the leaderboard and the final standings', async ({ page }) => {
    const answers: unknown[] = [];
    await page.route(`**/api/games/${GAME_ID}/answers/`, async (route) => {
      if (route.request().method() === 'POST') answers.push(route.request().postDataJSON());
      const base = questionState(1);
      await fulfill(route, {
        ...base,
        seq: base.seq + 1,
        question: { ...base.question!, selected_option: 'o2', answered_count: 1 },
      });
    });
    const push = await mockRoomSocket(page, 'tab-token', () => questionState(1));
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByText('Question 1 of 3')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'What is the capital of Japan?' }),
    ).toBeVisible();
    await expect(page.getByText('0 of 2 answered')).toBeVisible();
    await page.getByRole('button', { name: 'B: Kyoto' }).click();

    await expect(page.getByText('Answer locked in. Waiting for the others…')).toBeVisible();
    await expect(page.getByText('1 of 2 answered')).toBeVisible();
    await expect(page.getByRole('button', { name: 'A: Tokyo' })).toBeDisabled();
    expect(answers).toEqual([{ question: 1, option: 'o2' }]);

    push(revealState('o2'));
    await expect(page.getByText('Not quite')).toBeVisible();
    await expect(page.getByText('The answer was Tokyo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'A: Tokyo, correct answer' })).toBeVisible();
    await expect(page.getByLabel('Kyoto: 1 answer')).toBeVisible();
    await expect(page.getByText(/^Leaderboard in [56] s$/)).toBeVisible();
    // Only the host moves the room on early.
    await expect(page.getByRole('button', { name: 'Show leaderboard' })).toHaveCount(0);

    push(leaderboardState());
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible();
    await expect(page.getByTestId('standing')).toHaveCount(2);
    await expect(page.getByTestId('standing').first()).toContainText('Naz');

    push(
      roomState({
        state: 'finished',
        seq: 40,
        question_number: 3,
        standings: STANDINGS,
        summary: { score: 0, correct_count: 0, question_count: 3 },
      }),
    );
    await expect(page.getByRole('heading', { name: 'Final results' })).toBeVisible();
    await expect(page.getByText('You finished #2')).toBeVisible();
  });

  test('a choice the server remembers stays locked after a reload', async ({ page }) => {
    const base = questionState(2);
    await mockRoomSocket(page, 'tab-token', () => ({
      ...base,
      question: { ...base.question!, selected_option: 'o3', answered_count: 1 },
    }));
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByRole('button', { name: 'C: Osaka, your answer' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText('Answer locked in. Waiting for the others…')).toBeVisible();
  });
});

test.describe('host a game on this screen', () => {
  const screenMe = { id: 'h1', is_host: true, plays: false, left: false };
  const screenRoom = (overrides: Record<string, unknown> = {}) =>
    roomState({
      players: [],
      me: screenMe,
      room: {
        code: '483921',
        max_players: 20,
        min_players: 2,
        host: { ...players[0], id: 'h1', nickname: 'Host', plays: false },
      },
      ...overrides,
    });

  test('opens a room for a quiz, starts it and runs it from the keyboard', async ({ page }) => {
    const calls: { path: string; body: unknown }[] = [];
    await page.route('**/api/quizzes/?live=true', (route) =>
      fulfill(route, {
        count: 1,
        next: null,
        previous: null,
        results: [
          {
            slug: 'world-capitals',
            title: 'World Capitals',
            game_mode: 'classic_quiz',
            question_count: 10,
            category: { slug: 'geography', name: 'Geography', emoji: '🌍', color: '#0EA5E9' },
            cover: { emoji: '🗺️', color: '#0EA5E9' },
          },
        ],
      }),
    );
    await page.route('**/api/games/live/', async (route) => {
      if (route.request().method() === 'POST') {
        calls.push({ path: 'live', body: route.request().postDataJSON() });
      }
      await fulfill(route, { player_token: 'screen-token', game: screenRoom() }, 201);
    });
    for (const action of ['start', 'next', 'leave']) {
      await page.route(`**/api/games/${GAME_ID}/${action}/`, async (route) => {
        if (route.request().method() === 'POST') {
          calls.push({ path: action, body: route.request().postDataJSON() });
        }
        const replies: Record<string, unknown> = {
          start: screenRoom({
            state: 'countdown',
            seq: 9,
            players,
            phase_ends_at: new Date(Date.now() + 3_000).toISOString(),
          }),
          next: leaderboardState({ me: screenMe, players }),
          leave: screenRoom({ state: 'abandoned', seq: 99, me: { ...screenMe, left: true } }),
        };
        await fulfill(route, replies[action]);
      });
    }
    const push = await mockRoomSocket(page, 'screen-token', () => screenRoom());

    await page.goto('/host');
    await page.getByRole('button', { name: 'Host World Capitals' }).click();

    await expect(page).toHaveURL(new RegExp(`/room/${GAME_ID}$`));
    expect(calls[0]).toEqual({ path: 'live', body: { quiz: 'world-capitals', plays: false } });
    await expect(page.getByTestId('room-code')).toHaveText('483 921');
    await expect(page.getByText(/^Join at .+\/join$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start game' })).toBeDisabled();

    // Players arrive on their phones.
    push(screenRoom({ seq: 5, players }));
    await expect(page.getByTestId('room-player')).toHaveCount(2);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Space');
    await expect(page.getByText('Starting in')).toBeVisible();
    expect(calls.map((call) => call.path)).toEqual(['live', 'start']);

    // The question is for everyone to read; answers stay private.
    push({ ...questionState(1), me: screenMe, players });
    await expect(
      page.getByRole('heading', { name: 'What is the capital of Japan?' }),
    ).toBeVisible();
    await expect(page.getByText('0 of 2 answered')).toBeVisible();
    await expect(page.getByRole('button', { name: /Tokyo/ })).toHaveCount(0);

    push(revealState(null, { me: screenMe, players, result: null }));
    await expect(page.getByRole('heading', { name: 'How everyone answered' })).toBeVisible();
    await expect(page.getByText('Tokyo has been the capital since 1868.')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible();
    expect(calls.at(-1)).toEqual({ path: 'next', body: { after: 1, phase: 'question_ended' } });

    // Esc closes the room after a confirmation.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/host$/);
    expect(calls.at(-1)?.path).toBe('leave');
  });

  test('the host page fits small screens', async ({ page }) => {
    await page.route('**/api/quizzes/?live=true', (route) =>
      fulfill(route, { count: 0, next: null, previous: null, results: [] }),
    );
    await page.goto('/host');
    await expect(page.getByText('No quizzes can be played live yet.')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
