import '@/i18n';

import { render, screen, userEvent } from '@testing-library/react-native';

import { SystemStatusCard } from './status-card';
import type { StatusView } from './status-view';

const API_URL = 'http://192.168.1.173:8000';

const healthyView: StatusView = {
  summary: 'ok',
  clockOffsetMs: 12,
  rows: [
    { key: 'api', check: { state: 'ok', latencyMs: 42 } },
    { key: 'database', check: { state: 'ok', latencyMs: 3 } },
    { key: 'redis', check: { state: 'ok', latencyMs: 1 } },
    { key: 'channelLayer', check: { state: 'ok', latencyMs: 2 } },
    { key: 'websocket', check: { state: 'ok', latencyMs: 15 } },
  ],
};

const unreachableView: StatusView = {
  summary: 'unreachable',
  clockOffsetMs: null,
  rows: [
    { key: 'api', check: { state: 'error', detail: 'Network request failed' } },
    { key: 'database', check: { state: 'unknown' } },
    { key: 'redis', check: { state: 'unknown' } },
    { key: 'channelLayer', check: { state: 'unknown' } },
    { key: 'websocket', check: { state: 'error', detail: 'WebSocket connection failed' } },
  ],
};

describe('SystemStatusCard', () => {
  it('shows every check with a text state and latency (not color alone)', async () => {
    await render(
      <SystemStatusCard
        apiUrl={API_URL}
        view={healthyView}
        isRefreshing={false}
        onRetry={jest.fn()}
      />,
    );

    expect(screen.getByText('All systems operational')).toBeOnTheScreen();
    expect(screen.getByLabelText('Database: OK · 3 ms')).toBeOnTheScreen();
    expect(screen.getByLabelText('WebSocket: OK · 15 ms')).toBeOnTheScreen();
    expect(screen.getByLabelText('Clock offset: +12 ms')).toBeOnTheScreen();
    expect(screen.getByText(API_URL)).toBeOnTheScreen();
  });

  it('explains how to fix an unreachable backend and shows the error detail', async () => {
    await render(
      <SystemStatusCard
        apiUrl={API_URL}
        view={unreachableView}
        isRefreshing={false}
        onRetry={jest.fn()}
      />,
    );

    expect(screen.getByText("Can't reach the backend")).toBeOnTheScreen();
    expect(screen.getByText(/same Wi-Fi/)).toBeOnTheScreen();
    expect(screen.getByText('Network request failed')).toBeOnTheScreen();
    expect(screen.getByLabelText('Redis: Unknown')).toBeOnTheScreen();
    expect(screen.getByLabelText('Clock offset: —')).toBeOnTheScreen();
  });

  it('re-runs the checks when "Check again" is pressed', async () => {
    const onRetry = jest.fn();
    const user = userEvent.setup();
    await render(
      <SystemStatusCard
        apiUrl={API_URL}
        view={healthyView}
        isRefreshing={false}
        onRetry={onRetry}
      />,
    );

    await user.press(screen.getByRole('button', { name: 'Check again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('disables the retry button while checks are running', async () => {
    await render(
      <SystemStatusCard apiUrl={API_URL} view={healthyView} isRefreshing onRetry={jest.fn()} />,
    );

    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled();
  });
});
