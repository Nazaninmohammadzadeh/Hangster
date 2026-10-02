import { QueryClient } from '@tanstack/react-query';

/** Single app-wide cache for server state. Local UI state stays in components. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});
