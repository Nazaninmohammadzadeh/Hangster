import { ApiError, NetworkError, TimeoutError } from '@/lib/api/client';

import { shouldRetry } from './query-client';

describe('shouldRetry', () => {
  it('never retries client errors', () => {
    expect(shouldRetry(0, new ApiError(404, { error: { code: 'not_found' } }))).toBe(false);
    expect(shouldRetry(0, new ApiError(429, { error: { code: 'throttled' } }))).toBe(false);
  });

  it('does not make the user wait a second timeout', () => {
    expect(shouldRetry(0, new TimeoutError('Request timed out after 10000 ms'))).toBe(false);
  });

  it('retries quick network failures and server errors once', () => {
    expect(shouldRetry(0, new NetworkError('offline'))).toBe(true);
    expect(shouldRetry(0, new ApiError(503, null))).toBe(true);
    expect(shouldRetry(1, new NetworkError('offline'))).toBe(false);
  });
});
