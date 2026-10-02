import i18n from '@/i18n';

import { ApiError, NetworkError, TimeoutError } from './client';
import { describeError, fieldErrorMessages } from './error-messages';

const t = i18n.t.bind(i18n);

describe('describeError', () => {
  it('translates known API codes', () => {
    const error = new ApiError(401, {
      error: { code: 'invalid_credentials', message: 'server text' },
    });

    expect(describeError(error, t)).toBe('Incorrect email/username or password.');
  });

  it('falls back to the server message for unknown codes', () => {
    const error = new ApiError(400, {
      error: { code: 'brand_new_code', message: 'Server says no.' },
    });

    expect(describeError(error, t)).toBe('Server says no.');
  });

  it('explains throttling with the wait time', () => {
    const error = new ApiError(429, {
      error: { code: 'throttled', message: 'Slow down.', retry_after: 42 },
    });

    expect(describeError(error, t)).toBe('Too many attempts. Try again in 42 seconds.');
  });

  it.each([new NetworkError('offline'), new TimeoutError('slow')])(
    'treats %p as a connectivity problem',
    (error) => {
      expect(describeError(error, t)).toBe(
        "Can't reach Hangster. Check your connection and try again.",
      );
    },
  );
});

describe('fieldErrorMessages', () => {
  it('maps the first error of each field, preferring field-specific wording', () => {
    const error = new ApiError(400, {
      error: {
        code: 'validation_error',
        message: 'Invalid input.',
        fields: {
          email: [{ code: 'invalid', message: 'Enter a valid email address.' }],
          username: [{ code: 'username_taken', message: 'taken' }],
          password: [{ code: 'something_new', message: 'Server wording.' }],
        },
      },
    });

    expect(fieldErrorMessages(error, t)).toEqual({
      email: 'Enter a valid email address.',
      username: 'This username is taken.',
      password: 'Server wording.',
    });
  });

  it('returns nothing for non-API errors', () => {
    expect(fieldErrorMessages(new NetworkError('x'), t)).toEqual({});
  });
});
