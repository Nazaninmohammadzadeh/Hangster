import { ApiError, apiRequest, NetworkError, TimeoutError } from './client';

const originalFetch = globalThis.fetch;

function respondWith(status: number, body: unknown) {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

describe('apiRequest', () => {
  it('requests JSON from the base URL and returns status + data', async () => {
    respondWith(200, { hello: 'world' });

    const response = await apiRequest('/api/thing/', { baseUrl: 'http://backend:8000' });

    expect(response).toEqual({ status: 200, data: { hello: 'world' } });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://backend:8000/api/thing/',
      expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }),
    );
  });

  it('throws ApiError with status and body for unexpected statuses', async () => {
    respondWith(500, { detail: 'boom' });

    const error = await apiRequest('/x').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 500, body: { detail: 'boom' } });
  });

  it('returns accepted non-2xx statuses as data', async () => {
    respondWith(503, { status: 'degraded' });

    await expect(apiRequest('/x', { acceptStatuses: [503] })).resolves.toEqual({
      status: 503,
      data: { status: 'degraded' },
    });
  });

  it('throws NetworkError when the server is unreachable', async () => {
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    await expect(apiRequest('/x')).rejects.toBeInstanceOf(NetworkError);
  });

  it('throws TimeoutError when the server does not answer in time', async () => {
    jest.useFakeTimers();
    globalThis.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ) as unknown as typeof fetch;

    const request = apiRequest('/x', { timeoutMs: 100 });
    jest.advanceTimersByTime(100);

    await expect(request).rejects.toBeInstanceOf(TimeoutError);
  });
});
