import { QueryClient } from '@tanstack/react-query';

import { ApiError, TimeoutError } from '@/lib/api/client';

/**
 * One automatic retry, only where it can help quickly:
 * - client errors (4xx: not found, invalid, throttled) won't fix themselves;
 * - a timeout already waited the full request timeout, so retrying would double the wait —
 *   the screen shows the error with "Try again" instead.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) {
    return false;
  }
  if (error instanceof TimeoutError) {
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
