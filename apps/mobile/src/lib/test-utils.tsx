import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

/**
 * Renders with a fresh query cache: no retries, no garbage-collection timers, nothing shared.
 * The cache is returned too, e.g. to refetch like a pull-to-refresh would.
 */
export async function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    // gcTime Infinity: no garbage-collection timers that would keep Jest alive after the tests.
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  const result = await render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  return { ...result, queryClient };
}
