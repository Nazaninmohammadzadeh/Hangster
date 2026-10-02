/**
 * Diagnostics against the backend: GET /api/health/ and a /ws/health/ round
 * trip. Mirrors apps/mobile/src/lib (kept separate on purpose until a shared
 * package is justified — see docs/decisions.md).
 */

export type DependencyCheck = { status: 'ok' | 'error'; latency_ms: number; error?: string };

export type HealthReport = {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  environment: string;
  server_time: string;
  checks: { database: DependencyCheck; redis: DependencyCheck; channel_layer: DependencyCheck };
};

export type HealthResult = { report: HealthReport; latencyMs: number };

export type RealtimeResult = { latencyMs: number; clockOffsetMs: number; serverTime: string };

function isHealthReport(value: unknown): value is HealthReport {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<HealthReport>;
  return (
    (candidate.status === 'ok' || candidate.status === 'degraded') &&
    typeof candidate.server_time === 'string' &&
    typeof candidate.checks === 'object' &&
    candidate.checks !== null
  );
}

/** A 503 still carries a full report (some dependency is down), so it is data, not an error. */
export async function fetchHealth(apiUrl: string, timeoutMs = 8_000): Promise<HealthResult> {
  const startedAt = performance.now();
  const response = await fetch(`${apiUrl}/api/health/`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok && response.status !== 503) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }
  const body: unknown = await response.json();
  if (!isHealthReport(body)) {
    throw new Error('Unexpected response from /api/health/');
  }
  return { report: body, latencyMs: Math.round(performance.now() - startedAt) };
}

/** NTP-style estimate: assume the server stamped its reply half-way through the round trip. */
export function estimateClockOffset(sentAtMs: number, receivedAtMs: number, serverTimeMs: number) {
  return Math.round(serverTimeMs - (sentAtMs + receivedAtMs) / 2);
}

export function checkRealtime(wsUrl: string, timeoutMs = 8_000): Promise<RealtimeResult> {
  return new Promise((resolve, reject) => {
    // Not crypto.randomUUID(): it only exists in secure contexts, and LAN dev
    // pages (http://192.168.x.x:3000) are not secure contexts.
    const requestId = `health-${Math.random().toString(36).slice(2, 10)}`;
    const socket = new WebSocket(`${wsUrl}/ws/health/`);
    let pingSentAt = 0;
    let settled = false;

    const finish = (error: Error | null, result?: RealtimeResult) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close(1000);
      if (error) {
        reject(error);
      } else if (result) {
        resolve(result);
      }
    };
    const timer = setTimeout(
      () => finish(new Error(`No response within ${timeoutMs} ms`)),
      timeoutMs,
    );

    socket.onmessage = (event) => {
      let message: { type?: string; request_id?: string; payload?: Record<string, unknown> };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        finish(new Error('Server sent invalid JSON'));
        return;
      }
      if (message.type === 'health.hello') {
        pingSentAt = Date.now();
        socket.send(JSON.stringify({ type: 'health.ping', request_id: requestId }));
      } else if (message.type === 'health.pong' && message.request_id === requestId) {
        const receivedAt = Date.now();
        const serverTime = message.payload?.server_time;
        const serverTimeMs = typeof serverTime === 'string' ? Date.parse(serverTime) : NaN;
        if (typeof serverTime !== 'string' || Number.isNaN(serverTimeMs)) {
          finish(new Error('Pong is missing server_time'));
          return;
        }
        finish(null, {
          latencyMs: receivedAt - pingSentAt,
          clockOffsetMs: estimateClockOffset(pingSentAt, receivedAt, serverTimeMs),
          serverTime,
        });
      } else if (message.type === 'health.error') {
        finish(new Error(String(message.payload?.message ?? 'Server error')));
      }
    };
    socket.onerror = () => finish(new Error('WebSocket connection failed'));
    socket.onclose = (event) => finish(new Error(`Socket closed (code ${event.code})`));
  });
}
