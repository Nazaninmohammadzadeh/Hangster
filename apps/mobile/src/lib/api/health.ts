import { apiRequest } from './client';

export type DependencyCheck = {
  status: 'ok' | 'error';
  latency_ms: number;
  error?: string;
};

export type HealthReport = {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  environment: string;
  server_time: string;
  checks: {
    database: DependencyCheck;
    redis: DependencyCheck;
    channel_layer: DependencyCheck;
  };
};

export type HealthResult = { report: HealthReport; latencyMs: number };

export class InvalidHealthResponseError extends Error {
  name = 'InvalidHealthResponseError';
}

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

/** GET /api/health/. A 503 still carries a full report (a dependency is down). */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResult> {
  const startedAt = Date.now();
  const { data } = await apiRequest<unknown>('/api/health/', {
    acceptStatuses: [503],
    signal,
    timeoutMs: 8_000,
  });
  if (!isHealthReport(data)) {
    throw new InvalidHealthResponseError('Unexpected response from /api/health/');
  }
  return { report: data, latencyMs: Date.now() - startedAt };
}
