import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

const GAME_ID = '8f9c2c1e-0000-4000-8000-000000000001';
const now = () => new Date().toISOString();

const players = [
  {
    id: 'p1',
    nickname: 'Naz',
    avatar: { key: 'owl', emoji: '🦉', color: '#78716C' },
    is_host: true,
    online: true,
  },
  {
    id: 'p2',
    nickname: 'Ali',
    avatar: { key: 'fox', emoji: '🦊', color: '#F97316' },
    is_host: false,
    online: true,
  },
];

function roomState(overrides: Record<string, unknown> = {}) {
  return {
    id: GAME_ID,
    kind: 'live',
    state: 'lobby',
    seq: 3,
    quiz: {
      slug: 'world-capitals',
      title: 'World Capitals',
      cover: { emoji: '🗺️', color: '#0EA5E9' },
    },
    room: { code: '483921', max_players: 20, min_players: 2, countdown_ends_at: null },
    players,
    me: { id: 'p2', is_host: false, left: false },
    server_time: now(),
    ...overrides,
  };
}

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
  body: JSON.stringify(body),
});

/** Mocks avatars, join and the room socket; returns the server side of the socket. */
async function mockRooms(page: Page, join: { status: number; body: unknown }) {
  await page.route('**/api/profiles/avatars/', (route) =>
    route.fulfill(json(players.map((p) => p.avatar))),
  );
  await page.route('**/api/games/join/', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill(json({}));
      return;
    }
    await route.fulfill(json(join.body, join.status));
  });
  let server: WebSocketRoute | null = null;
  await page.routeWebSocket(`**/ws/games/${GAME_ID}/`, (socket) => {
    server = socket;
    socket.onMessage((message) => {
      const data = JSON.parse(String(message));
      if (data.type === 'game.auth' && data.payload.token === 'tab-token') {
        socket.send(
          JSON.stringify({
            v: 1,
            type: 'game.state_sync',
            ts: now(),
            seq: 3,
            payload: roomState(),
          }),
        );
      } else if (data.type === 'game.auth') {
        socket.close({ code: 4401 });
      }
    });
  });
  return { server: () => server };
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
    const rooms = await mockRooms(page, {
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
    rooms.server()?.send(
      JSON.stringify({
        v: 1,
        type: 'game.state_sync',
        ts: now(),
        seq: 4,
        payload: roomState({
          seq: 4,
          players: [...players, { ...players[1], id: 'p3', nickname: 'Sara', online: false }],
        }),
      }),
    );
    await expect(page.getByTestId('room-player')).toHaveCount(3);
    await expect(page.getByTestId('room-player').nth(2)).toContainText('Offline');

    // The host starts: every device counts down to the same moment.
    rooms.server()?.send(
      JSON.stringify({
        v: 1,
        type: 'game.state_sync',
        ts: now(),
        seq: 5,
        payload: roomState({
          seq: 5,
          state: 'countdown',
          room: {
            code: '483921',
            max_players: 20,
            min_players: 2,
            countdown_ends_at: new Date(Date.now() + 1_500).toISOString(),
          },
        }),
      }),
    );
    await expect(page.getByText('Starting in')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'The game has started!' })).toBeVisible({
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
