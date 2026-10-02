/**
 * Turns API/network errors into localized, user-facing messages.
 * The API sends stable codes; the app owns the wording (see locales/*.json).
 */

import type { TFunction } from 'i18next';

import i18n from '@/i18n';

import { ApiError, NetworkError, TimeoutError, type ApiFieldError } from './client';

function translateCode(code: string, t: TFunction, field?: string): string | null {
  const keys = [field ? `errors.fields.${field}.${code}` : null, `errors.codes.${code}`];
  for (const key of keys) {
    if (key && i18n.exists(key)) {
      return t(key);
    }
  }
  return null;
}

/** One message for the whole form (banner). */
export function describeError(error: unknown, t: TFunction): string {
  if (error instanceof NetworkError || error instanceof TimeoutError) {
    return t('errors.network');
  }
  if (error instanceof ApiError) {
    if (error.code === 'throttled') {
      return t('errors.throttled', { seconds: error.retryAfter ?? 60 });
    }
    return translateCode(error.code, t) ?? error.message;
  }
  return t('errors.unexpected');
}

/** Per-field messages for a validation error: `{ email: 'An account with this email…' }`. */
export function fieldErrorMessages(error: unknown, t: TFunction): Record<string, string> {
  if (!(error instanceof ApiError)) {
    return {};
  }
  const messages: Record<string, string> = {};
  for (const [field, errors] of Object.entries(error.fields)) {
    const first: ApiFieldError | undefined = errors[0];
    if (first) {
      messages[field] = translateCode(first.code, t, field) ?? first.message;
    }
  }
  return messages;
}
