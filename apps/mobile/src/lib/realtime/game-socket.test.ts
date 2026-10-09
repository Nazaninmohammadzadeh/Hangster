import { lobbyGame } from '@/lib/api/games-fixtures';

import { connectGameSocket, type GameSocketLike } from './game-socket';

class FakeSocket implements GameSocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  sent: unknown[] = [];
  closed = false;
  closedWith: number | undefined;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close(code?: number) {
    this.closed = true;
    this.closedWith = code;
  }

  // Test helpers: what the server does.
  serverSends(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  serverCloses(code: number) {
    this.onclose?.({ code });
  }
}

function setup(overrides: Partial<Parameters<typeof connectGameSocket>[0]> = {}) {
  const sockets: FakeSocket[] = [];
  const onState = jest.fn();
  const onStatus = jest.fn();
  const onFinalClose = jest.fn();
  const connection = connectGameSocket({
    url: 'ws://backend/ws/games/room1/',
    token: 'secret',
    onState,
    onStatus,
    onFinalClose,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    backoffMs: [100, 200],
    heartbeatMs: 1_000,
    pongTimeoutMs: 500,
    ...overrides,
  });
  return { sockets, onState, onStatus, onFinalClose, connection };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('connectGameSocket', () => {
  it('authenticates in the first message and hands over every state', () => {
    const { sockets, onState, onStatus } = setup();
    const [socket] = sockets;

    socket.onopen?.();
    expect(socket.sent).toEqual([
      { type: 'game.auth', request_id: 'auth', payload: { token: 'secret' } },
    ]);

    socket.serverSends({ type: 'game.state_sync', seq: 3, payload: lobbyGame() });
    expect(onStatus).toHaveBeenLastCalledWith('open');
    expect(onState).toHaveBeenCalledWith(lobbyGame());
  });

  it('reconnects with backoff after a dropped connection', () => {
    const { sockets, onStatus } = setup();
    sockets[0].serverCloses(1006);

    expect(onStatus).toHaveBeenLastCalledWith('reconnecting');
    jest.advanceTimersByTime(99);
    expect(sockets).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    sockets[1].serverCloses(1006);
    jest.advanceTimersByTime(200);
    expect(sockets).toHaveLength(3);
  });

  it.each([4401, 4403, 4404, 4410])('stops for good on close code %i', (code) => {
    const { sockets, onStatus, onFinalClose } = setup();

    sockets[0].serverCloses(code);
    jest.advanceTimersByTime(10_000);

    expect(sockets).toHaveLength(1);
    expect(onStatus).toHaveBeenLastCalledWith('closed');
    expect(onFinalClose).toHaveBeenCalledWith(code);
  });

  it('pings while open and drops a connection that stops answering', () => {
    const { sockets } = setup();
    const [socket] = sockets;
    socket.serverSends({ type: 'game.state_sync', payload: lobbyGame() });

    jest.advanceTimersByTime(1_000);
    expect(socket.sent).toContainEqual({ type: 'game.ping', request_id: 'ping-1' });
    socket.serverSends({ type: 'game.pong', payload: { server_time: new Date().toISOString() } });
    jest.advanceTimersByTime(600);
    expect(socket.closed).toBe(false); // answered in time

    jest.advanceTimersByTime(400); // second ping, never answered
    expect(socket.sent).toContainEqual({ type: 'game.ping', request_id: 'ping-2' });
    jest.advanceTimersByTime(500);
    expect(socket.closed).toBe(true); // closing triggers a reconnect
  });

  it('closes cleanly when the screen goes away', () => {
    const { sockets, connection, onStatus } = setup();

    connection.close();
    sockets[0].serverCloses(1000);
    jest.advanceTimersByTime(10_000);

    expect(sockets[0].closedWith).toBe(1000);
    expect(sockets).toHaveLength(1);
    expect(onStatus).not.toHaveBeenCalledWith('reconnecting');
  });
});
