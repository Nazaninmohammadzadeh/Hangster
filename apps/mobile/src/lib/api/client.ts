/**
 * Fetch wrapper for the Hangster REST API.
 *
 * - typed errors: ApiError (HTTP status + the API's error envelope), NetworkError, TimeoutError
 * - per-request timeout, and cancellation through TanStack Query's signal
 * - `auth: true` attaches the access token; on 401 it refreshes the session once
 *   (single-flight, see lib/auth/session.ts) and retries the request
 * - JSON in/out; payloads keep the backend's snake_case field names
 */

import { API_URL } from '@/config/env';

export type ApiFieldError = { code: string; message: string };

type ErrorEnvelope = {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, ApiFieldError[]>;
    retry_after?: number;
  };
};

export class ApiError extends Error {
  name = 'ApiError';
  /** Stable machine-readable code from the API (see docs/api.md), e.g. `email_taken`. */
  readonly code: string;
  readonly fields: Record<string, ApiFieldError[]>;
  readonly retryAfter: number | null;

  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const envelope =
      typeof body === 'object' && body !== null ? ((body as ErrorEnvelope).error ?? {}) : {};
    super(envelope.message ?? `Request failed with status ${status}`);
    this.code = envelope.code ?? 'http_error';
    this.fields = envelope.fields ?? {};
    this.retryAfter = typeof envelope.retry_after === 'number' ? envelope.retry_after : null;
  }
}

export class NetworkError extends Error {
  name = 'NetworkError';
}

export class TimeoutError extends Error {
  name = 'TimeoutError';
}

/** Provided by the session layer so this module never imports it (no cycles). */
export type ApiAuthBridge = {
  getAccessToken: () => string | null;
  /** Resolves to a fresh access token, or null when the session is over. */
  refreshAccessToken: () => Promise<string | null>;
};

let authBridge: ApiAuthBridge | null = null;

export function configureApiAuth(bridge: ApiAuthBridge | null): void {
  authBridge = bridge;
}

export type ApiRequestOptions = Omit<RequestInit, 'signal' | 'body'> & {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Non-2xx statuses whose body is still a valid response (e.g. 503 health report). */
  acceptStatuses?: number[];
  baseUrl?: string;
  /** JSON request body (sets Content-Type). */
  json?: unknown;
  /** Send the access token and transparently refresh it once on 401. */
  auth?: boolean;
};

export type ApiResponse<T> = { status: number; data: T };

const DEFAULT_TIMEOUT_MS = 10_000;

const notAuthenticated = () =>
  new ApiError(401, { error: { code: 'not_authenticated', message: 'Sign in required.' } });

export async function apiRequest<T>(
  path: string,
  { acceptStatuses = [], auth = false, ...options }: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  let token: string | null = null;
  if (auth) {
    token = authBridge?.getAccessToken() ?? (await authBridge?.refreshAccessToken()) ?? null;
    if (!token) {
      throw notAuthenticated();
    }
  }

  let response = await send(path, options, token);
  if (auth && response.status === 401) {
    const fresh = await authBridge?.refreshAccessToken();
    if (!fresh) {
      throw notAuthenticated();
    }
    response = await send(path, options, fresh);
  }

  if (!response.ok && !acceptStatuses.includes(response.status)) {
    throw new ApiError(response.status, response.data);
  }
  return { status: response.status, data: response.data as T };
}

type RawResponse = { ok: boolean; status: number; data: unknown };

async function send(
  path: string,
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    baseUrl = API_URL,
    signal,
    headers,
    json,
    ...init
  }: Omit<ApiRequestOptions, 'acceptStatuses' | 'auth'>,
  token: string | null,
): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : undefined,
      signal: controller.signal,
    });
    return { ok: response.ok, status: response.status, data: await parseBody(response) };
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
