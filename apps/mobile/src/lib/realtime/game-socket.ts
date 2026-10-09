/**
 * Live room connection (`/ws/games/<id>/`, docs/realtime-protocol.md).
 *
 * - Authenticates with the player token in the first message (never in the URL).
 * - Every `game.state_sync` is the whole state for this player: the caller keeps the one
 *   with the highest `seq`, so a missed or late message is corrected by the next one.
 * - Reconnects with backoff after network loss; a reconnect simply gets the current state.
 * - A ping every 20 s detects dead connections (e.g. after switching networks) that the
 *   operating system would only notice much later.
 * - Close codes 4401/4403/4404/4410 are final: no reconnecting.
 */

import type { GameState } from '@/lib/api/games';
import { serverClock } from '@/lib/games/server-clock';

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** The subset of the WebSocket API used here (tests inject a fake). */
export type GameSocketLike = {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
};

/** Not authenticated, not allowed (left), no such game, game over. */
export const FINAL_CLOSE_CODES = new Set([4401, 4403, 4404, 4410]);

const DEFAULT_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 10_000];

export type GameSocketOptions = {
  url: string;
  token: string;
  onState: (state: GameState) => void;
  onStatus?: (status: SocketStatus) => void;
  /** The server ended the connection for good (code from FINAL_CLOSE_CODES). */
  onFinalClose?: (code: number) => void;
  createSocket?: (url: string) => GameSocketLike;
  heartbeatMs?: number;
  pongTimeoutMs?: number;
  backoffMs?: number[];
};

export function connectGameSocket({
  url,
  token,
  onState,
  onStatus,
  onFinalClose,
  createSocket = (target) => new WebSocket(target) as unknown as GameSocketLike,
  heartbeatMs = 20_000,
  pongTimeoutMs = 10_000,
  backoffMs = DEFAULT_BACKOFF_MS,
}: GameSocketOptions): { close: () => void } {
  let socket: GameSocketLike | null = null;
  let stopped = false;
  let failures = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let pongTimer: ReturnType<typeof setTimeout> | null = null;
  let pingSentAt = 0;
  let pings = 0;

  const stopHeartbeat = () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (pongTimer) clearTimeout(pongTimer);
    heartbeatTimer = null;
    pongTimer = null;
  };

  const send = (message: object) => socket?.send(JSON.stringify(message));

  const startHeartbeat = () => {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() => {
      pings += 1;
      pingSentAt = Date.now();
      send({ type: 'game.ping', request_id: `ping-${pings}` });
      pongTimer ??= setTimeout(() => socket?.close(), pongTimeoutMs); // dead link: reconnect
    }, heartbeatMs);
  };

  const open = () => {
    const current = createSocket(url);
    socket = current;
    current.onopen = () => send({ type: 'game.auth', request_id: 'auth', payload: { token } });
    current.onmessage = (event) => {
      if (socket !== current || typeof event.data !== 'string') return;
      let message: { type?: string; payload?: unknown };
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === 'game.state_sync') {
        failures = 0;
        onStatus?.('open');
        startHeartbeat();
        onState(message.payload as GameState);
      } else if (message.type === 'game.pong') {
        if (pongTimer) clearTimeout(pongTimer);
        pongTimer = null;
        const serverTime = (message.payload as { server_time?: string } | undefined)?.server_time;
        if (serverTime) serverClock.observe(serverTime, pingSentAt, Date.now());
      }
    };
    current.onerror = () => {}; // a close event follows
    current.onclose = (event) => {
      if (socket !== current) return;
      stopHeartbeat();
      socket = null;
      if (stopped) return;
      if (FINAL_CLOSE_CODES.has(event.code)) {
        stopped = true;
        onStatus?.('closed');
        onFinalClose?.(event.code);
        return;
      }
      onStatus?.('reconnecting');
      const delay = backoffMs[Math.min(failures, backoffMs.length - 1)];
      failures += 1;
      reconnectTimer = setTimeout(open, delay);
    };
  };

  open();

  return {
    close() {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      stopHeartbeat();
      const current = socket;
      socket = null;
      current?.close(1000);
    },
  };
}
