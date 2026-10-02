import { API_URL } from '@/config/env';
import { useSystemStatus } from '@/hooks/use-system-status';

import { SystemStatusCard } from './status-card';

/** Live diagnostics: real backend health endpoint + real WebSocket round trip. */
export function SystemStatus() {
  const { view, isRefreshing, refresh } = useSystemStatus();

  return (
    <SystemStatusCard apiUrl={API_URL} view={view} isRefreshing={isRefreshing} onRetry={refresh} />
  );
}
