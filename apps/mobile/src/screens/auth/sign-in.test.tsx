import '@/i18n';

import { render, screen, userEvent } from '@testing-library/react-native';

import { ApiError, NetworkError } from '@/lib/api/client';
import { signIn } from '@/lib/auth/session';

import { SignIn } from './sign-in';

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/lib/auth/session', () => ({ signIn: jest.fn() }));

const mockedSignIn = jest.mocked(signIn);

async function fillAndSubmit(identifier: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email or username'), identifier);
  await user.type(screen.getByLabelText('Password'), password);
  await user.press(screen.getByRole('button', { name: 'Sign in' }));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('SignIn', () => {
  it('validates required fields without calling the API', async () => {
    const user = userEvent.setup();
    await render(<SignIn />);

    await user.press(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(mockedSignIn).not.toHaveBeenCalled();
  });

  it('signs in with trimmed credentials and closes the modal', async () => {
    mockedSignIn.mockResolvedValue({} as never);
    await render(<SignIn />);

    await fillAndSubmit('  nazanin ', 'correct-horse');

    expect(mockedSignIn).toHaveBeenCalledWith('nazanin', 'correct-horse');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('shows the localized invalid-credentials message', async () => {
    mockedSignIn.mockRejectedValue(
      new ApiError(401, { error: { code: 'invalid_credentials', message: 'x' } }),
    );
    await render(<SignIn />);

    await fillAndSubmit('nazanin', 'wrong-password');

    expect(await screen.findByText('Incorrect email/username or password.')).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('explains connectivity problems', async () => {
    mockedSignIn.mockRejectedValue(new NetworkError('offline'));
    await render(<SignIn />);

    await fillAndSubmit('nazanin', 'whatever-pass');

    expect(
      await screen.findByText("Can't reach Hangster. Check your connection and try again."),
    ).toBeOnTheScreen();
  });

  it('switches to sign-up and forgot-password', async () => {
    const user = userEvent.setup();
    await render(<SignIn />);

    await user.press(screen.getByRole('link', { name: 'Create an account' }));
    await user.press(screen.getByRole('link', { name: 'Forgot password?' }));

    expect(mockRouter.replace).toHaveBeenCalledWith('/sign-up');
    expect(mockRouter.push).toHaveBeenCalledWith('/forgot-password');
  });
});
