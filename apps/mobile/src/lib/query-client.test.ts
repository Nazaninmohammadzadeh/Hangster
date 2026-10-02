import { ApiError, NetworkError } from '@/lib/api/client';

import { shouldRetry } from './query-client';

describe('shouldRetry', () => {
  it('never retries client errors', () => {
    expect(shouldRetry(0, new ApiError(404, { error: { code: 'not_found' } }))).toBe(false);
    expect(shouldRetry(0, new ApiError(429, { error: { code: 'throttled' } }))).toBe(false);
  });

  it('retries network and server errors once', () => {
    expect(shouldRetry(0, new NetworkError('offline'))).toBe(true);
    expect(shouldRetry(0, new ApiError(503, null))).toBe(true);
    expect(shouldRetry(1, new NetworkError('offline'))).toBe(false);
  });
});
