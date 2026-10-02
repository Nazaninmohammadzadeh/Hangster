import '@/i18n';

import { render, screen, userEvent } from '@testing-library/react-native';

import type { Me } from '@/lib/api/auth';
import { useAuthStore } from '@/lib/auth/auth-store';
import { signOut } from '@/lib/auth/session';

import { Profile } from './index';

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/lib/auth/session', () => ({ signOut: jest.fn().mockResolvedValue(undefined) }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const me: Me = {
  id: 'b1c0',
  username: 'nazanin',
  email: 'nazanin@example.com',
  display_name: 'Nazanin',
  avatar: { key: 'fox', emoji: '🦊', color: '#F97316' },
  date_joined: '2026-10-02T12:00:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Profile tab', () => {
  it('invites guests to create an account or sign in', async () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    const user = userEvent.setup();
    await render(<Profile />);

    expect(screen.getByText("You're playing as a guest")).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Create account' }));
    await user.press(screen.getByRole('button', { name: 'I already have an account' }));

    expect(mockRouter.push).toHaveBeenNthCalledWith(1, '/sign-up');
    expect(mockRouter.push).toHaveBeenNthCalledWith(2, '/sign-in');
  });

  it('shows the signed-in account and signs out', async () => {
    useAuthStore.setState({ status: 'signedIn', user: me });
    const user = userEvent.setup();
    await render(<Profile />);

    expect(screen.getByText('Nazanin')).toBeOnTheScreen();
    expect(screen.getByText('@nazanin')).toBeOnTheScreen();
    expect(screen.getByText('Member since October 2026')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Edit profile' }));
    await user.press(screen.getByRole('button', { name: 'Sign out' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/edit-profile');
    expect(signOut).toHaveBeenCalled();
  });
});
