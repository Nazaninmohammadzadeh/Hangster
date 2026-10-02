import type { Page } from '@playwright/test';

export type MockBackendState = {
  health: 'ok' | 'degraded' | 'down';
  websocket: 'ok' | 'down';
};

const now = () => new Date().toISOString();

const healthyReport = () => ({
  status: 'ok',
  service: 'hangster-backend',
  version: '0.1.0',
  environment: 'development',
  server_time: now(),
  checks: {
    database: { status: 'ok', latency_ms: 3.2 },
    redis: { status: 'ok', latency_ms: 1.1 },
    channel_layer: { status: 'ok', latency_ms: 2.4 },
  },
});

const degradedReport = () => ({
  ...healthyReport(),
  status: 'degraded',
  checks: {
    ...healthyReport().checks,
    redis: { status: 'error', latency_ms: 2001, error: 'ConnectionError: refused' },
  },
});

/**
 * Mocks the backend's /api/health/ and /ws/health/ endpoints. The returned
 * state object is live: change it mid-test to simulate the backend recovering.
 */
export async function mockBackend(page: Page, initial: MockBackendState) {
  const state = { ...initial };

  await page.route('**/api/health/', async (route) => {
    if (state.health === 'down') {
      await route.abort('connectionrefused');
      return;
    }
    await route.fulfill({
      status: state.health === 'ok' ? 200 : 503,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(state.health === 'ok' ? healthyReport() : degradedReport()),
    });
  });

  await page.routeWebSocket('**/ws/health/', (socket) => {
    if (state.websocket === 'down') {
      socket.close({ code: 1011, reason: 'unavailable' });
      return;
    }
    socket.send(
      JSON.stringify({
        v: 1,
        type: 'health.hello',
        ts: now(),
        payload: { server_time: now(), protocol_version: 1 },
      }),
    );
    socket.onMessage((message) => {
      const data = JSON.parse(String(message));
      if (data.type === 'health.ping') {
        socket.send(
          JSON.stringify({
            v: 1,
            type: 'health.pong',
            ts: now(),
            request_id: data.request_id,
            payload: { server_time: now() },
          }),
        );
      }
    });
  });

  return state;
}
