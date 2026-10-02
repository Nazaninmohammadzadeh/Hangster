import '@/i18n';

import { render, screen, userEvent } from '@testing-library/react-native';

import { ApiError } from '@/lib/api/client';
import { signUp } from '@/lib/auth/session';

import { SignUp } from './sign-up';

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/lib/auth/session', () => ({ signUp: jest.fn() }));

const mockedSignUp = jest.mocked(signUp);

beforeEach(() => {
  jest.clearAllMocks();
});

async function fill(values: Record<string, string>) {
  const user = userEvent.setup();
  for (const [label, value] of Object.entries(values)) {
    await user.type(screen.getByLabelText(label), value);
  }
  await user.press(screen.getByRole('button', { name: 'Create account' }));
}

describe('SignUp', () => {
  it('checks username and password rules before calling the API', async () => {
    await render(<SignUp />);

    await fill({ Email: 'naz@example.com', Username: 'a b', Password: 'short' });

    expect(screen.getByText('Use 3–20 letters, numbers or underscores.')).toBeOnTheScreen();
    expect(screen.getByText('Use at least 8 characters.')).toBeOnTheScreen();
    expect(mockedSignUp).not.toHaveBeenCalled();
  });

  it('creates the account, omitting an empty display name', async () => {
    mockedSignUp.mockResolvedValue({} as never);
    await render(<SignUp />);

    await fill({ Email: ' naz@example.com ', Username: 'nazanin', Password: 'long-enough-pass' });

    expect(mockedSignUp).toHaveBeenCalledWith({
      email: 'naz@example.com',
      username: 'nazanin',
      password: 'long-enough-pass',
    });
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('shows server field errors under the matching inputs', async () => {
    mockedSignUp.mockRejectedValue(
      new ApiError(400, {
        error: {
          code: 'validation_error',
          message: 'Invalid input.',
          fields: {
            email: [{ code: 'email_taken', message: 'x' }],
            password: [{ code: 'password_too_common', message: 'x' }],
          },
        },
      }),
    );
    await render(<SignUp />);

    await fill({ Email: 'naz@example.com', Username: 'nazanin', Password: 'password123' });

    expect(await screen.findByText('An account with this email already exists.')).toBeOnTheScreen();
    expect(screen.getByText('This password is too common.')).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
