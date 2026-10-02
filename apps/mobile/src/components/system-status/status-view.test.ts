import type { HealthResult } from '@/lib/api/health';
import type { RealtimeCheckResult } from '@/lib/realtime/health-check';

import { buildStatusView, type QueryLike } from './status-view';

const healthy: HealthResult = {
  latencyMs: 42,
  report: {
    status: 'ok',
    service: 'hangster-backend',
    version: '0.1.0',
    environment: 'development',
    server_time: '2026-10-02T10:00:00.000Z',
    checks: {
      database: { status: 'ok', latency_ms: 3 },
      redis: { status: 'ok', latency_ms: 1 },
      channel_layer: { status: 'ok', latency_ms: 2 },
    },
  },
};

const realtimeOk: RealtimeCheckResult = {
  latencyMs: 15,
  clockOffsetMs: -120,
  serverTime: '2026-10-02T10:00:00.000Z',
};

const pending = { status: 'pending' } as const;
const success = <T>(data: T): QueryLike<T> => ({ status: 'success', data });
const failure = (message: string): QueryLike<never> => ({
  status: 'error',
  error: new Error(message),
});

function rowState(view: ReturnType<typeof buildStatusView>, key: string) {
  return view.rows.find((row) => row.key === key)?.check;
}

describe('buildStatusView', () => {
  it('is "checking" while either query is pending', () => {
    const view = buildStatusView(pending, pending);

    expect(view.summary).toBe('checking');
    expect(view.rows.every((row) => row.check.state === 'pending')).toBe(true);
    expect(view.clockOffsetMs).toBeNull();
  });

  it('is "ok" when every dependency and the websocket pass', () => {
    const view = buildStatusView(success(healthy), success(realtimeOk));

    expect(view.summary).toBe('ok');
    expect(view.rows.map((row) => row.key)).toEqual([
      'api',
      'database',
      'redis',
      'channelLayer',
      'websocket',
    ]);
    expect(rowState(view, 'database')).toEqual({ state: 'ok', latencyMs: 3 });
    expect(view.clockOffsetMs).toBe(-120);
  });

  it('is "degraded" and points at the failing dependency', () => {
    const redisDown: HealthResult = {
      ...healthy,
      report: {
        ...healthy.report,
        status: 'degraded',
        checks: {
          ...healthy.report.checks,
          redis: { status: 'error', latency_ms: 2000, error: 'ConnectionError: refused' },
        },
      },
    };

    const view = buildStatusView(success(redisDown), success(realtimeOk));

    expect(view.summary).toBe('degraded');
    expect(rowState(view, 'redis')).toEqual({ state: 'error', detail: 'ConnectionError: refused' });
    expect(rowState(view, 'database')).toEqual({ state: 'ok', latencyMs: 3 });
  });

  it('is "unreachable" when the API fails, with dependency states unknown', () => {
    const view = buildStatusView(failure('Network request failed'), failure('socket failed'));

    expect(view.summary).toBe('unreachable');
    expect(rowState(view, 'api')).toEqual({ state: 'error', detail: 'Network request failed' });
    expect(rowState(view, 'redis')).toEqual({ state: 'unknown' });
  });

  it('is "degraded" when only the websocket fails', () => {
    const view = buildStatusView(success(healthy), failure('Socket closed (code 1006)'));

    expect(view.summary).toBe('degraded');
    expect(rowState(view, 'websocket')).toEqual({
      state: 'error',
      detail: 'Socket closed (code 1006)',
    });
  });
});
