import { ApiError } from './client';
import { fetchHealth, InvalidHealthResponseError, type HealthReport } from './health';

const originalFetch = globalThis.fetch;

const okReport: HealthReport = {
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
};

function respondWith(status: number, body: unknown) {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('fetchHealth', () => {
  it('returns the report from /api/health/', async () => {
    respondWith(200, okReport);

    const result = await fetchHealth();

    expect(result.report).toEqual(okReport);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/health\/$/),
      expect.any(Object),
    );
  });

  it('treats 503 as a degraded report instead of an exception', async () => {
    const degraded = {
      ...okReport,
      status: 'degraded',
      checks: { ...okReport.checks, redis: { status: 'error', latency_ms: 2001, error: 'down' } },
    };
    respondWith(503, degraded);

    const result = await fetchHealth();

    expect(result.report.status).toBe('degraded');
    expect(result.report.checks.redis.status).toBe('error');
  });

  it('throws ApiError for other failing statuses', async () => {
    respondWith(500, { detail: 'boom' });

    await expect(fetchHealth()).rejects.toBeInstanceOf(ApiError);
  });

  it('rejects payloads that are not a health report', async () => {
    respondWith(200, { hello: 'world' });

    await expect(fetchHealth()).rejects.toBeInstanceOf(InvalidHealthResponseError);
  });
});
