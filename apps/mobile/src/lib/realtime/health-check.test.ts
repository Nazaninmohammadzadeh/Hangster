import {
  checkRealtime,
  estimateClockOffset,
  RealtimeCheckError,
  type SocketLike,
} from './health-check';

class FakeSocket implements SocketLike {
  onmessage: SocketLike['onmessage'] = null;
  onerror: SocketLike['onerror'] = null;
  onclose: SocketLike['onclose'] = null;
  sent: string[] = [];
  closed = false;

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }

  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  lastSent() {
    return JSON.parse(this.sent[this.sent.length - 1]);
  }
}

function start(socket: FakeSocket, options: Parameters<typeof checkRealtime>[0] = {}) {
  return checkRealtime({ url: 'ws://test/ws/health/', createSocket: () => socket, ...options });
}

afterEach(() => {
  jest.useRealTimers();
});

describe('estimateClockOffset', () => {
  it('assumes the server stamped its reply half-way through the round trip', () => {
    // Sent at 1000, received at 1040 (device clock); server said 1520 at the midpoint (1020).
    expect(estimateClockOffset(1_000, 1_040, 1_520)).toBe(500);
  });
});

describe('checkRealtime', () => {
  it('completes hello → ping → pong and reports latency and clock offset', async () => {
    const socket = new FakeSocket();
    const timestamps = [1_000, 1_040];
    const result = start(socket, { now: () => timestamps.shift() ?? 0 });

    socket.receive({ v: 1, type: 'health.hello', payload: {} });
    const ping = socket.lastSent();
    expect(ping.type).toBe('health.ping');
    socket.receive({
      v: 1,
      type: 'health.pong',
      request_id: ping.request_id,
      payload: { server_time: new Date(1_520).toISOString() },
    });

    await expect(result).resolves.toEqual({
      latencyMs: 40,
      clockOffsetMs: 500,
      serverTime: new Date(1_520).toISOString(),
    });
    expect(socket.closed).toBe(true);
  });

  it('ignores pongs that answer a different request', async () => {
    jest.useFakeTimers();
    const socket = new FakeSocket();
    const result = start(socket, { timeoutMs: 1_000 });

    socket.receive({ type: 'health.hello', payload: {} });
    socket.receive({
      type: 'health.pong',
      request_id: 'someone-else',
      payload: { server_time: 'x' },
    });
    jest.advanceTimersByTime(1_000);

    await expect(result).rejects.toMatchObject({ code: 'timeout' });
  });

  it('fails with connection_failed when the socket errors', async () => {
    const socket = new FakeSocket();
    const result = start(socket);

    socket.onerror?.({});

    await expect(result).rejects.toMatchObject({ code: 'connection_failed' });
  });

  it('fails with closed when the server closes the socket (e.g. 4404)', async () => {
    const socket = new FakeSocket();
    const result = start(socket);

    socket.onclose?.({ code: 4404 });

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RealtimeCheckError);
    expect(error).toMatchObject({ code: 'closed', message: expect.stringContaining('4404') });
  });

  it('surfaces server-side protocol errors', async () => {
    const socket = new FakeSocket();
    const result = start(socket);

    socket.receive({ type: 'health.error', payload: { code: 'invalid_json', message: 'bad' } });

    await expect(result).rejects.toMatchObject({ code: 'server_error', message: 'bad' });
  });

  it('rejects invalid JSON from the server', async () => {
    const socket = new FakeSocket();
    const result = start(socket);

    socket.onmessage?.({ data: '{nope' });

    await expect(result).rejects.toMatchObject({ code: 'invalid_message' });
  });

  it('stops when the caller aborts', async () => {
    const socket = new FakeSocket();
    const controller = new AbortController();
    const result = start(socket, { signal: controller.signal });

    controller.abort();

    await expect(result).rejects.toMatchObject({ code: 'aborted' });
    expect(socket.closed).toBe(true);
  });
});
