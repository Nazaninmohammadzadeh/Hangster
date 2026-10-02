/**
 * Minimal fetch wrapper for the Hangster REST API.
 *
 * - typed errors: ApiError (HTTP status), NetworkError, TimeoutError
 * - per-request timeout, and cancellation through TanStack Query's signal
 * - JSON in/out; API payloads keep the backend's snake_case field names
 */

import { API_URL } from '@/config/env';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  name = 'NetworkError';
}

export class TimeoutError extends Error {
  name = 'TimeoutError';
}

export type ApiRequestOptions = Omit<RequestInit, 'signal'> & {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Non-2xx statuses whose body is still a valid response (e.g. 503 health report). */
  acceptStatuses?: number[];
  baseUrl?: string;
};

export type ApiResponse<T> = { status: number; data: T };

const DEFAULT_TIMEOUT_MS = 10_000;

export async function apiRequest<T>(
  path: string,
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    acceptStatuses = [],
    baseUrl = API_URL,
    signal,
    headers,
    ...init
  }: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error; // cancelled by the caller (e.g. query unmounted) — not a failure
    }
    if (controller.signal.aborted) {
      throw new TimeoutError(`Request timed out after ${timeoutMs} ms`);
    }
    throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }

  const data = await parseBody(response);
  if (!response.ok && !acceptStatuses.includes(response.status)) {
    throw new ApiError(`Request failed with status ${response.status}`, response.status, data);
  }
  return { status: response.status, data: data as T };
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
