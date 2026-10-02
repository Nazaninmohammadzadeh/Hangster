import {
  displayNameError,
  emailError,
  newPasswordError,
  normalizeDisplayName,
  requiredError,
  usernameError,
} from './validation';

describe('validation', () => {
  it.each([
    ['', 'required'],
    ['ab', 'invalid_username'],
    ['has space', 'invalid_username'],
    ['x'.repeat(21), 'invalid_username'],
    ['nazanin_42', null],
  ])('username %p → %p', (value, expected) => {
    expect(usernameError(value)).toBe(expected);
  });

  it.each([
    ['', 'required'],
    ['not-an-email', 'invalid'],
    ['naz@example.com', null],
  ])('email %p → %p', (value, expected) => {
    expect(emailError(value)).toBe(expected);
  });

  it('requires 8+ characters for new passwords', () => {
    expect(newPasswordError('')).toBe('required');
    expect(newPasswordError('short')).toBe('password_too_short');
    expect(newPasswordError('long-enough')).toBeNull();
  });

  it('normalizes and checks display names like the server', () => {
    expect(normalizeDisplayName('  Naz   Z  ')).toBe('Naz Z');
    expect(displayNameError('   ')).toBe('display_name_blank');
    expect(displayNameError('   ', { optional: true })).toBeNull();
    expect(displayNameError('y'.repeat(31))).toBe('display_name_too_long');
  });

  it('flags blank required values', () => {
    expect(requiredError('  ')).toBe('required');
    expect(requiredError('x')).toBeNull();
  });
});
