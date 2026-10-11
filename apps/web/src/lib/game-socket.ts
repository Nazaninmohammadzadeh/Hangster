/**
 * Live room connection (`/ws/games/<id>/`, docs/realtime-protocol.md) — the browser twin
 * of the mobile client: auth in the first message, every `game.state_sync` is the whole
 * state, reconnect with backoff, a ping every 20 s keeps the player online and replaces dead
 * connections (pongs also calibrate the server clock), close codes 4401/4403/4404/4410 are
 * final.
 */

import type { RoomState } from '@/lib/games';
import { serverClock } from '@/lib/server-clock';

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export const FINAL_CLOSE_CODES = new Set([4401, 4403, 4404, 4410]);
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 10_000];

type Options = {
  url: string;
  token: string;
  onState: (state: RoomState) => void;
  onStatus: (status: SocketStatus) => void;
  onFinalClose: (code: number) => void;
};

export function connectGameSocket({ url, token, onState, onStatus, onFinalClose }: Options) {
  let socket: WebSocket | null = null;
  let stopped = false;
  let failures = 0;
  let reconnectTimer: number | undefined;
  let heartbeatTimer: number | undefined;
  let pongTimer: number | undefined;
  let pings = 0;
  let pingSentAt = 0;

  const stopHeartbeat = () => {
    window.clearInterval(heartbeatTimer);
    window.clearTimeout(pongTimer);
    heartbeatTimer = undefined;
    pongTimer = undefined;
  };

  const open = () => {
    const current = new WebSocket(url);
    socket = current;
    current.onopen = () =>
      current.send(JSON.stringify({ type: 'game.auth', request_id: 'auth', payload: { token } }));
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
        onStatus('open');
        onState(message.payload as RoomState);
        if (heartbeatTimer === undefined) {
          const ping = () => {
            pings += 1;
            pingSentAt = Date.now();
            current.send(JSON.stringify({ type: 'game.ping', request_id: `ping-${pings}` }));
            pongTimer ??= window.setTimeout(() => current.close(), 10_000);
          };
          ping(); // right away: the pong calibrates the server clock for the countdowns
          heartbeatTimer = window.setInterval(ping, 20_000);
        }
      } else if (message.type === 'game.pong') {
        window.clearTimeout(pongTimer);
        pongTimer = undefined;
        const serverTime = (message.payload as { server_time?: string } | undefined)?.server_time;
        if (serverTime) serverClock.observe(serverTime, pingSentAt, Date.now());
      }
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      stopHeartbeat();
      socket = null;
      if (stopped) return;
      if (FINAL_CLOSE_CODES.has(event.code)) {
        stopped = true;
        onStatus('closed');
        onFinalClose(event.code);
        return;
      }
      onStatus('reconnecting');
      reconnectTimer = window.setTimeout(
        open,
        BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)],
      );
      failures += 1;
    };
  };

  open();

  return {
    close() {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      stopHeartbeat();
      const current = socket;
      socket = null;
      current?.close(1000);
    },
  };
}
