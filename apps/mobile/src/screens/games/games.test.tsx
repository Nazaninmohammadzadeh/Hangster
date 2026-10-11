import '@/i18n';

import { screen, userEvent } from '@testing-library/react-native';

import { gamesApi, type GameHistoryItem } from '@/lib/api/games';
import { activeGame } from '@/lib/api/games-fixtures';
import { useAuthStore } from '@/lib/auth/auth-store';
import { __resetActiveGameForTests, setActiveGame } from '@/lib/games/active-game';
import { renderWithQuery } from '@/lib/test-utils';

import { Games } from './index';

const mockRouter = { push: jest.fn(), navigate: jest.fn() };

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
  gamesApi: { history: jest.fn(), state: jest.fn() },
}));

const api = jest.mocked(gamesApi);

const finished: GameHistoryItem = {
  id: 'g1',
  mode: 'classic_quiz',
  kind: 'solo',
  scored: true,
  quiz: activeGame().quiz,
  score: 3000,
  correct_count: 3,
  question_count: 10,
  finished_at: '2026-10-03T12:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  __resetActiveGameForTests();
});

describe('Games tab', () => {
  it('invites guests to sign in to keep a history', async () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    const user = userEvent.setup();
    await renderWithQuery(<Games />);

    expect(screen.getByText('Keep your game history')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Sign in' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/sign-in');
    expect(api.history).not.toHaveBeenCalled();
  });

  it('lists the finished games of the account', async () => {
    useAuthStore.setState({ status: 'signedIn', user: null });
    api.history.mockResolvedValue({ count: 1, next: null, previous: null, results: [finished] });
    const user = userEvent.setup();
    await renderWithQuery(<Games />);

    await user.press(await screen.findByRole('button', { name: /^World Capitals, 3\/10 correct/ }));

    expect(screen.getByText('3/10 correct · 3,000 points')).toBeOnTheScreen();
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/play/[id]',
      params: { id: 'g1' },
    });
  });

  it('points to the catalog when there is no history yet', async () => {
    useAuthStore.setState({ status: 'signedIn', user: null });
    api.history.mockResolvedValue({ count: 0, next: null, previous: null, results: [] });
    const user = userEvent.setup();
    await renderWithQuery(<Games />);

    await user.press(await screen.findByRole('button', { name: 'Find a quiz' }));

    expect(screen.getByText('No finished games yet. Pick a quiz and play!')).toBeOnTheScreen();
    expect(mockRouter.navigate).toHaveBeenCalledWith('/discover');
  });

  it('offers to continue the game in progress', async () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    await setActiveGame({ id: 'g9', token: 'token', quizTitle: 'World Capitals' });
    api.state.mockResolvedValue(activeGame({ id: 'g9' }));
    const user = userEvent.setup();
    await renderWithQuery(<Games />);

    await user.press(
      await screen.findByRole('button', {
        name: 'Continue playing: World Capitals, Question 1 of 2',
      }),
    );

    expect(api.state).toHaveBeenCalledWith(
      'g9',
      { kind: 'player', token: 'token' },
      expect.anything(),
    );
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/play/[id]',
      params: { id: 'g9' },
    });
  });
});
