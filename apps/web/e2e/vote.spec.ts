import { expect, test } from '@playwright/test';

import {
  AVATARS,
  fulfill,
  GAME_ID,
  mockRoomSocket,
  players,
  roomState,
  voteRevealState,
  voteState,
} from './game-fixtures';

const groupFinished = (me: Record<string, unknown>, mine: unknown) =>
  roomState({
    mode: 'this_or_that',
    scored: false,
    state: 'finished',
    seq: 60,
    question_number: 3,
    me,
    group_results: {
      questions: [
        {
          number: 1,
          text: 'Pizza or burger?',
          options: [
            { id: 'c1', text: 'Pizza', count: 3, percent: 100 },
            { id: 'c2', text: 'Burger', count: 0, percent: 0 },
          ],
          majority_option: 'c1',
          selected_option: 'c1',
        },
        {
          number: 2,
          text: 'Coffee or tea?',
          options: [
            { id: 'd1', text: 'Coffee', count: 2, percent: 67 },
            { id: 'd2', text: 'Tea', count: 1, percent: 33 },
          ],
          majority_option: 'd1',
          selected_option: 'd2',
        },
      ],
      most_united: 1,
      most_divisive: 2,
      best_pair: {
        players: [
          { id: 'p1', nickname: 'Naz', avatar: AVATARS.owl },
          { id: 'p2', nickname: 'Ali', avatar: AVATARS.fox },
        ],
        same: 2,
        of: 2,
      },
    },
    my_results: mine,
  });

test.describe('This or That in the browser', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      ([id]) => window.sessionStorage.setItem(`hangster.room.${id}`, 'tab-token'),
      [GAME_ID],
    );
  });

  test('votes, sees the split and ends with the group results', async ({ page }) => {
    const votes: unknown[] = [];
    await page.route(`**/api/games/${GAME_ID}/answers/`, async (route) => {
      if (route.request().method() === 'POST') votes.push(route.request().postDataJSON());
      const base = voteState(1);
      await fulfill(route, {
        ...base,
        seq: base.seq + 1,
        question: { ...base.question!, selected_option: 'c2', answered_count: 1 },
      });
    });
    const push = await mockRoomSocket(page, 'tab-token', () => voteState(1));
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByRole('heading', { name: 'Pizza or burger?' })).toBeVisible();
    await expect(page.getByText('0 of 3 voted')).toBeVisible();
    await expect(page.getByText(/^Score/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Burger' }).click();

    await expect(page.getByText('Voted! Waiting for the others…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Burger' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(votes).toEqual([{ question: 1, option: 'c2' }]);

    push(voteRevealState('c2'));
    await expect(page.getByText("You're in the minority 🦄")).toBeVisible();
    await expect(page.getByText('The room picked: Pizza')).toBeVisible();
    await expect(page.getByLabel('Pizza: 67%, 2 votes')).toBeVisible();
    await expect(page.getByLabel('Burger: 33%, 1 vote')).toBeVisible();
    await expect(page.getByLabel('Naz, Ali')).toBeVisible();
    await expect(page.getByText(/^Next question in [56] s$/)).toBeVisible();

    push(
      groupFinished(
        { id: 'p2', is_host: false, plays: true, left: false },
        {
          question_count: 2,
          votes: 2,
          with_majority: 1,
          best_match: {
            player: { id: 'p1', nickname: 'Naz', avatar: AVATARS.owl },
            same: 1,
            of: 2,
          },
        },
      ),
    );
    await expect(page.getByRole('heading', { name: 'Group results' })).toBeVisible();
    await expect(page.getByText('With the majority on 1 of 2 questions')).toBeVisible();
    await expect(page.getByText('Your best match: Naz (1 of 2)')).toBeVisible();
    await expect(page.getByText('Most alike: Naz & Ali')).toBeVisible();
    await expect(page.getByLabel('Tea: 33%, 1 vote')).toBeVisible();
  });

  test('the shared screen shows the choices, the split with voters, then the group', async ({
    page,
  }) => {
    const screenMe = { id: 'h1', is_host: true, plays: false, left: false };
    const skips: unknown[] = [];
    await page.route(`**/api/games/${GAME_ID}/next/`, async (route) => {
      if (route.request().method() === 'POST') skips.push(route.request().postDataJSON());
      await fulfill(route, voteState(2, { me: screenMe, players }));
    });
    const push = await mockRoomSocket(page, 'tab-token', () =>
      voteState(1, { me: screenMe, players }),
    );
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByRole('heading', { name: 'Pizza or burger?' })).toBeVisible();
    await expect(page.getByText('0 of 3 voted')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pizza' })).toHaveCount(0); // the screen doesn't vote

    push({ ...voteRevealState(null), me: screenMe, players, result: null });
    await expect(page.getByLabel('Pizza: 67%, 2 votes')).toBeVisible();
    await expect(page.getByText(/You're (with|in)/)).toHaveCount(0); // nothing personal
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Enter');
    await expect.poll(() => skips).toEqual([{ after: 1, phase: 'question_ended' }]);

    push(groupFinished(screenMe, null));
    await expect(page.getByRole('heading', { name: 'Group results' })).toBeVisible();
    await expect(page.getByText('The group was most divided on')).toBeVisible();
    await expect(page.getByText('Coffee 67% · Tea 33%')).toBeVisible();
    await expect(page.getByText('With the majority', { exact: false })).toHaveCount(0);
  });

  test('Would You Rather uses the same screens in its own words', async ({ page }) => {
    const reveal = voteRevealState('c1');
    await mockRoomSocket(page, 'tab-token', () => ({
      ...reveal,
      mode: 'would_you_rather',
      question: {
        ...reveal.question!,
        type: 'would_you_rather',
        text: 'Would you rather travel the world but never stay anywhere for more than a month, or live in your dream country?',
      },
    }));
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByText('The room would rather: Pizza')).toBeVisible();
    await expect(page.getByText("You're with the majority 👍")).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Would you rather travel/ })).toBeVisible();
  });
});
