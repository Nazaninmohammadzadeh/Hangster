import { useQuery } from '@tanstack/react-query';

import { buildStatusView } from '@/components/system-status/status-view';
import { fetchHealth } from '@/lib/api/health';
import { checkRealtime } from '@/lib/realtime/health-check';

export function useSystemStatus() {
  // Diagnostics must show the current truth: no retries that would hide a failure.
  const health = useQuery({
    queryKey: ['system', 'health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
    staleTime: 0,
  });
  const realtime = useQuery({
    queryKey: ['system', 'realtime'],
    queryFn: ({ signal }) => checkRealtime({ signal }),
    retry: false,
    staleTime: 0,
  });

  return {
    view: buildStatusView(health, realtime),
    isRefreshing: health.isFetching || realtime.isFetching,
    refresh: () => {
      void health.refetch();
      void realtime.refetch();
    },
  };
}
