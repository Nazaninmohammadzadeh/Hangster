import { QueryClient } from '@tanstack/react-query';

import { ApiError } from '@/lib/api/client';

/** Client errors (4xx: not found, invalid, throttled) won't fix themselves; others get one retry. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) {
    return false;
  }
  return failureCount < 1;
}

/** Single app-wide cache for server state. Local UI state stays in components. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetry,
      staleTime: 30_000,
    },
  },
});
