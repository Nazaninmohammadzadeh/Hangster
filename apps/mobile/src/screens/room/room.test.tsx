import '@/i18n';

import { screen, userEvent } from '@testing-library/react-native';

import { catalogApi } from '@/lib/api/catalog';
import { quizDetail } from '@/lib/api/catalog-fixtures';
import { ApiError } from '@/lib/api/client';
import { gamesApi } from '@/lib/api/games';
import { lobbyGame } from '@/lib/api/games-fixtures';
import { profileApi } from '@/lib/api/profile';
import { useAuthStore } from '@/lib/auth/auth-store';
import { __resetActiveGameForTests, useActiveGameStore } from '@/lib/games/active-game';
import { renderWithQuery } from '@/lib/test-utils';

import { HostGame } from './host';
import { JoinGame } from './join';

const mockRouter = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/games/active-game-storage', () => ({
  activeGameStorage: {
    read: jest.fn().mockResolvedValue(null),
    write: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('@/lib/api/games', () => ({
  ...jest.requireActual('@/lib/api/games'),
  gamesApi: { joinRoom: jest.fn(), hostRoom: jest.fn() },
}));
jest.mock('@/lib/api/catalog', () => ({
  ...jest.requireActual('@/lib/api/catalog'),
  catalogApi: { getQuiz: jest.fn() },
}));
jest.mock('@/lib/api/profile', () => ({
  profileApi: {
    listAvatars: jest.fn().mockResolvedValue([
      { key: 'owl', emoji: '🦉', color: '#78716C' },
      { key: 'fox', emoji: '🦊', color: '#F97316' },
    ]),
  },
}));

const api = jest.mocked(gamesApi);

beforeEach(() => {
  jest.clearAllMocks();
  __resetActiveGameForTests();
  useAuthStore.setState({ status: 'signedOut', user: null });
  jest.mocked(profileApi.listAvatars).mockResolvedValue([
    { key: 'owl', emoji: '🦉', color: '#78716C' },
    { key: 'fox', emoji: '🦊', color: '#F97316' },
  ]);
});

describe('JoinGame', () => {
  it('checks the code and the name before asking the server', async () => {
    const user = userEvent.setup();
    await renderWithQuery(<JoinGame />);

    await user.type(screen.getByLabelText('Room code'), '12a3');
    await user.press(screen.getByRole('button', { name: 'Join' }));

    expect(screen.getByText('Enter the 6-digit code.')).toBeOnTheScreen();
    expect(screen.getByText("Display name can't be empty.")).toBeOnTheScreen();
    expect(api.joinRoom).not.toHaveBeenCalled();
  });

  it('joins with the code, name and avatar, then opens the room', async () => {
    api.joinRoom.mockResolvedValue({ player_token: 'guest-token', game: lobbyGame() });
    const user = userEvent.setup();
    await renderWithQuery(<JoinGame />);

    await user.type(screen.getByLabelText('Room code'), '483921');
    await user.type(screen.getByLabelText('Your name in the game'), '  Ali  ');
    await user.press(await screen.findByRole('radio', { name: 'Fox' }));
    await user.press(screen.getByRole('button', { name: 'Join' }));

    expect(api.joinRoom).toHaveBeenCalledWith(
      '483921',
      { nickname: 'Ali', avatar: 'fox' },
      { signedIn: false },
    );
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/play/[id]',
      params: { id: 'room1' },
    });
    expect(useActiveGameStore.getState().game).toEqual({
      id: 'room1',
      token: 'guest-token',
      quizTitle: 'World Capitals',
    });
  });

  it('shows the reason a room refused', async () => {
    const user = userEvent.setup();
    await renderWithQuery(<JoinGame />);
    await user.type(screen.getByLabelText('Room code'), '483921');
    await user.type(screen.getByLabelText('Your name in the game'), 'Ali');

    api.joinRoom.mockRejectedValueOnce(
      new ApiError(409, { error: { code: 'nickname_taken', message: 'x' } }),
    );
    await user.press(screen.getByRole('button', { name: 'Join' }));
    expect(
      await screen.findByText('Someone in this room already uses this name.'),
    ).toBeOnTheScreen();

    api.joinRoom.mockRejectedValueOnce(
      new ApiError(404, { error: { code: 'room_not_found', message: 'x' } }),
    );
    await user.press(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByText('No open room uses this code.')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('fills in the profile of a signed-in player', async () => {
    useAuthStore.setState({
      status: 'signedIn',
      user: {
        id: 'u1',
        username: 'nazanin',
        email: 'n@example.com',
        display_name: 'Nazanin',
        avatar: { key: 'owl', emoji: '🦉', color: '#78716C' },
        date_joined: '2026-10-02T12:00:00Z',
      },
    });
    await renderWithQuery(<JoinGame />);

    expect(screen.getByLabelText('Your name in the game')).toHaveDisplayValue('Nazanin');
    expect(await screen.findByRole('radio', { name: 'Owl' })).toBeChecked();
  });
});

describe('HostGame', () => {
  it('opens a room for the quiz and goes to its lobby', async () => {
    jest.mocked(catalogApi.getQuiz).mockResolvedValue(quizDetail());
    api.hostRoom.mockResolvedValue({ player_token: 'host-token', game: lobbyGame() });
    const user = userEvent.setup();
    await renderWithQuery(<HostGame slug="world-capitals" />);

    expect(await screen.findByText(/Create a room for World Capitals/)).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Your name in the game'), 'Naz');
    await user.press(screen.getByRole('button', { name: 'Create room' }));

    expect(api.hostRoom).toHaveBeenCalledWith(
      'world-capitals',
      { nickname: 'Naz', avatar: undefined },
      { signedIn: false },
    );
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/play/[id]',
      params: { id: 'room1' },
    });
  });
});
