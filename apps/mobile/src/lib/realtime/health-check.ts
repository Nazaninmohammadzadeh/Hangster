/**
 * One-shot WebSocket diagnostic against `/ws/health/`:
 * connect → receive `health.hello` → send `health.ping` → receive `health.pong`.
 *
 * A pong proves the full realtime path (socket + server + channel layer). The
 * round trip also yields an NTP-style clock-offset estimate — the technique
 * live games use to render server-authoritative timers.
 */

import { WS_URL } from '@/config/env';

export type RealtimeCheckResult = {
  latencyMs: number;
  /** serverClock - deviceClock, in ms (positive: device clock is behind). */
  clockOffsetMs: number;
  serverTime: string;
};

export type RealtimeErrorCode =
  'timeout' | 'aborted' | 'connection_failed' | 'closed' | 'invalid_message' | 'server_error';

export class RealtimeCheckError extends Error {
  name = 'RealtimeCheckError';

  constructor(
    message: string,
    readonly code: RealtimeErrorCode,
  ) {
    super(message);
  }
}

/** The subset of the WebSocket API this module relies on (lets tests inject a fake). */
export type SocketLike = {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
};

type CheckOptions = {
  url?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  now?: () => number;
  createSocket?: (url: string) => SocketLike;
};

/** NTP-style estimate: assume the server stamped its reply half-way through the round trip. */
export function estimateClockOffset(
  sentAtMs: number,
  receivedAtMs: number,
  serverTimeMs: number,
): number {
  return Math.round(serverTimeMs - (sentAtMs + receivedAtMs) / 2);
}

export function checkRealtime({
  url = `${WS_URL}/ws/health/`,
  timeoutMs = 8_000,
  signal,
  now = Date.now,
  createSocket = (target) => new WebSocket(target) as unknown as SocketLike,
}: CheckOptions = {}): Promise<RealtimeCheckResult> {
  return new Promise((resolve, reject) => {
    const requestId = `health-${Math.random().toString(36).slice(2, 10)}`;
    let pingSentAt = 0;
    let settled = false;
    const socket = createSocket(url);

    const settle = (outcome: { error: RealtimeCheckError } | { result: RealtimeCheckResult }) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close(1000);
      } catch {
        // already closed
      }
      if ('error' in outcome) {
        reject(outcome.error);
      } else {
        resolve(outcome.result);
      }
    };
    const fail = (message: string, code: RealtimeErrorCode) =>
      settle({ error: new RealtimeCheckError(message, code) });
    const onAbort = () => fail('Check cancelled', 'aborted');
    const timer = setTimeout(
      () => fail(`No response within ${timeoutMs} ms`, 'timeout'),
      timeoutMs,
    );
    signal?.addEventListener('abort', onAbort);

    socket.onmessage = (event) => {
      let message: { type?: string; request_id?: string; payload?: Record<string, unknown> };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        fail('Server sent invalid JSON', 'invalid_message');
        return;
      }

      if (message.type === 'health.hello') {
        pingSentAt = now();
        socket.send(JSON.stringify({ type: 'health.ping', request_id: requestId }));
      } else if (message.type === 'health.pong' && message.request_id === requestId) {
        const receivedAt = now();
        const serverTime = message.payload?.server_time;
        const serverTimeMs = typeof serverTime === 'string' ? Date.parse(serverTime) : NaN;
        if (typeof serverTime !== 'string' || Number.isNaN(serverTimeMs)) {
          fail('Pong is missing server_time', 'invalid_message');
          return;
        }
        settle({
          result: {
            latencyMs: receivedAt - pingSentAt,
            clockOffsetMs: estimateClockOffset(pingSentAt, receivedAt, serverTimeMs),
            serverTime,
          },
        });
      } else if (message.type === 'health.error') {
        fail(String(message.payload?.message ?? 'Server error'), 'server_error');
      }
    };
    socket.onerror = () => fail('WebSocket connection failed', 'connection_failed');
    socket.onclose = (event) => fail(`Socket closed (code ${event.code})`, 'closed');
  });
}
