import { expect, test, type Page } from '@playwright/test';

import {
  AVATARS,
  fulfill,
  GAME_ID,
  json,
  mockRoomSocket,
  players,
  roomState,
} from './game-fixtures';

/** Mocks avatars, join and the room socket; returns a function that pushes states. */
async function mockRooms(page: Page, join: { status: number; body: unknown }) {
  await page.route('**/api/profiles/avatars/', (route) =>
    route.fulfill(json(Object.values(AVATARS))),
  );
  await page.route('**/api/games/join/', (route) => fulfill(route, join.body, join.status));
  return mockRoomSocket(page, 'tab-token', () => roomState());
}

test.describe('join a room from the browser', () => {
  test('checks the code and the name first', async ({ page }) => {
    await mockRooms(page, { status: 201, body: {} });
    await page.goto('/join');

    await page.getByLabel('Room code').fill('12a3');
    await page.getByRole('button', { name: 'Join' }).click();

    await expect(page.getByText('Enter the 6-digit code.')).toBeVisible();
    await expect(page.getByText('Enter a name (up to 30 characters).')).toBeVisible();
  });

  test('shows why a room refused', async ({ page }) => {
    await mockRooms(page, {
      status: 404,
      body: { error: { code: 'room_not_found', message: 'No open room uses this code.' } },
    });
    await page.goto('/join?code=483921');

    await expect(page.getByLabel('Room code')).toHaveValue('483921');
    await page.getByLabel('Your name in the game').fill('Ali');
    await page.getByRole('button', { name: 'Join' }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'No open room' })).toBeVisible();
  });

  test('joins, then follows the lobby live until the game starts', async ({ page }) => {
    const push = await mockRooms(page, {
      status: 201,
      body: { player_token: 'tab-token', game: roomState() },
    });
    await page.goto('/join');
    await page.getByLabel('Room code').fill('483921');
    await page.getByLabel('Your name in the game').fill('Ali');
    await page.getByRole('radio', { name: 'fox' }).click();
    await page.getByRole('button', { name: 'Join' }).click();

    await expect(page).toHaveURL(new RegExp(`/room/${GAME_ID}$`));
    await expect(page.getByTestId('room-code')).toHaveText('483 921');
    await expect(page.getByRole('heading', { name: 'Players 2 / 20' })).toBeVisible();
    await expect(page.getByTestId('room-player')).toHaveCount(2);
    await expect(page.getByText('Waiting for the host to start…')).toBeVisible();

    // Someone else joins: the server pushes the new state.
    push(
      roomState({
        seq: 4,
        players: [...players, { ...players[1], id: 'p3', nickname: 'Sara', online: false }],
      }),
    );
    await expect(page.getByTestId('room-player')).toHaveCount(3);
    await expect(page.getByTestId('room-player').nth(2)).toContainText('Offline');

    // The host starts: every device counts down to the same moment.
    push(
      roomState({
        seq: 5,
        state: 'countdown',
        phase_ends_at: new Date(Date.now() + 1_500).toISOString(),
      }),
    );
    await expect(page.getByText('Starting in')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Get ready…' })).toBeVisible({
      timeout: 5_000,
    });
  });

  test('a room page needs this tab to have joined', async ({ page }) => {
    await mockRooms(page, { status: 201, body: {} });
    await page.goto(`/room/${GAME_ID}`);

    await expect(page.getByText("This room isn't open in this browser tab.")).toBeVisible();
    await expect(page.getByRole('link', { name: 'Join a game' })).toHaveAttribute('href', '/join');
  });

  test('the join page fits small screens', async ({ page }) => {
    await mockRooms(page, { status: 201, body: {} });
    await page.goto('/join');
    await expect(page.getByRole('heading', { name: 'Join a game' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
