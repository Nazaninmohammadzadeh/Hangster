/**
 * Client-side checks for instant feedback. They mirror the server rules, but
 * the server stays authoritative — its errors are shown too.
 * Each validator returns an error code (an `errors.codes.*` key) or null.
 */

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_DISPLAY_NAME_LENGTH = 30;

export function requiredError(value: string): string | null {
  return value.trim() ? null : 'required';
}

export function emailError(value: string): string | null {
  if (!value.trim()) {
    return 'required';
  }
  return EMAIL_PATTERN.test(value.trim()) ? null : 'invalid';
}

export function usernameError(value: string): string | null {
  if (!value.trim()) {
    return 'required';
  }
  return USERNAME_PATTERN.test(value.trim()) ? null : 'invalid_username';
}

export function newPasswordError(value: string): string | null {
  if (!value) {
    return 'required';
  }
  return value.length >= MIN_PASSWORD_LENGTH ? null : 'password_too_short';
}

/** Collapses whitespace like the server does before measuring. */
export function normalizeDisplayName(value: string): string {
  return value.split(/\s+/).filter(Boolean).join(' ');
}

export function displayNameError(value: string, { optional = false } = {}): string | null {
  const normalized = normalizeDisplayName(value);
  if (!normalized) {
    return optional ? null : 'display_name_blank';
  }
  return normalized.length <= MAX_DISPLAY_NAME_LENGTH ? null : 'display_name_too_long';
}
