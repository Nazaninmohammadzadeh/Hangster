import { serverClock } from '@/lib/games/server-clock';

import { gamesApi } from './games';

const originalFetch = globalThis.fetch;

function respondWith(body: unknown) {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  }) as unknown as typeof fetch;
}

const firstCall = () => jest.mocked(globalThis.fetch).mock.calls[0];
const headersOfFirstCall = () => firstCall()[1]?.headers as Record<string, string>;

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('gamesApi', () => {
  it('authenticates game requests with the player token and feeds the server clock', async () => {
    const observe = jest.spyOn(serverClock, 'observe');
    respondWith({ id: 'g1', server_time: '2026-10-03T12:00:00.000Z' });

    await gamesApi.answer('g1', { kind: 'player', token: 'secret' }, 2, 'o3');

    const [url, init] = firstCall();
    expect(url).toMatch(/\/api\/games\/g1\/answers\/$/);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ question: 2, option: 'o3' }));
    expect(headersOfFirstCall().Authorization).toBe('Player secret');
    expect(observe).toHaveBeenCalledWith(
      '2026-10-03T12:00:00.000Z',
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('starts a guest game without any credentials', async () => {
    respondWith({ player_token: 't', game: { server_time: '2026-10-03T12:00:00.000Z' } });

    await gamesApi.startSolo('world-capitals', { signedIn: false });

    expect(headersOfFirstCall().Authorization).toBeUndefined();
    expect(firstCall()[1]?.body).toBe(JSON.stringify({ quiz: 'world-capitals' }));
  });
});
