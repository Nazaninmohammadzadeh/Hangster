/**
 * Pure mapping from the two diagnostic queries to what the status card shows.
 * Kept free of React so every state combination is easy to unit test.
 */

import type { HealthResult } from '@/lib/api/health';
import type { RealtimeCheckResult } from '@/lib/realtime/health-check';

/** Structural subset of a TanStack Query result. */
export type QueryLike<T> = {
  status: 'pending' | 'error' | 'success';
  data?: T;
  error?: unknown;
};

export type RowKey = 'api' | 'database' | 'redis' | 'channelLayer' | 'websocket';

export type RowCheck =
  | { state: 'pending' }
  | { state: 'unknown' }
  | { state: 'ok'; latencyMs: number }
  | { state: 'error'; detail?: string };

export type StatusSummary = 'checking' | 'ok' | 'degraded' | 'unreachable';

export type StatusView = {
  summary: StatusSummary;
  rows: { key: RowKey; check: RowCheck }[];
  clockOffsetMs: number | null;
};

const DEPENDENCIES = [
  ['database', 'database'],
  ['redis', 'redis'],
  ['channelLayer', 'channel_layer'],
] as const;

function errorDetail(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function buildStatusView(
  health: QueryLike<HealthResult>,
  realtime: QueryLike<RealtimeCheckResult>,
): StatusView {
  const rows: StatusView['rows'] = [];

  if (health.status === 'success' && health.data) {
    rows.push({ key: 'api', check: { state: 'ok', latencyMs: health.data.latencyMs } });
    for (const [key, name] of DEPENDENCIES) {
      const check = health.data.report.checks[name];
      rows.push({
        key,
        check:
          check?.status === 'ok'
            ? { state: 'ok', latencyMs: check.latency_ms }
            : { state: 'error', detail: check?.error },
      });
    }
  } else if (health.status === 'error') {
    rows.push({ key: 'api', check: { state: 'error', detail: errorDetail(health.error) } });
    // Backend unreachable: dependency state is unknown, not necessarily broken.
    for (const [key] of DEPENDENCIES) {
      rows.push({ key, check: { state: 'unknown' } });
    }
  } else {
    rows.push({ key: 'api', check: { state: 'pending' } });
    for (const [key] of DEPENDENCIES) {
      rows.push({ key, check: { state: 'pending' } });
    }
  }

  if (realtime.status === 'success' && realtime.data) {
    rows.push({ key: 'websocket', check: { state: 'ok', latencyMs: realtime.data.latencyMs } });
  } else if (realtime.status === 'error') {
    rows.push({ key: 'websocket', check: { state: 'error', detail: errorDetail(realtime.error) } });
  } else {
    rows.push({ key: 'websocket', check: { state: 'pending' } });
  }

  let summary: StatusSummary;
  if (health.status === 'pending' || realtime.status === 'pending') {
    summary = 'checking';
  } else if (health.status === 'error') {
    summary = 'unreachable';
  } else {
    summary = rows.every((row) => row.check.state === 'ok') ? 'ok' : 'degraded';
  }

  return {
    summary,
    rows,
    clockOffsetMs:
      realtime.status === 'success' && realtime.data ? realtime.data.clockOffsetMs : null,
  };
}
