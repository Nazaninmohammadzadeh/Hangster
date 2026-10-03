import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

/** Renders with a fresh query cache: no retries, no garbage-collection timers, nothing shared. */
export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    // gcTime Infinity: no garbage-collection timers that would keep Jest alive after the tests.
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
