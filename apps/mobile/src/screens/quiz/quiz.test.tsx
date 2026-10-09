import '@/i18n';

import type { InfiniteData } from '@tanstack/react-query';
import { act, screen, userEvent } from '@testing-library/react-native';

import { catalogKeys } from '@/hooks/use-catalog';
import { catalogApi, type DiscoverFeed, type Page, type QuizCard } from '@/lib/api/catalog';
import { page, quizCard, quizDetail } from '@/lib/api/catalog-fixtures';
import { ApiError, NetworkError } from '@/lib/api/client';
import { gamesApi } from '@/lib/api/games';
import { activeGame } from '@/lib/api/games-fixtures';
import { useAuthStore } from '@/lib/auth/auth-store';
import { __resetActiveGameForTests, useActiveGameStore } from '@/lib/games/active-game';
import { renderWithQuery } from '@/lib/test-utils';

import { QuizScreen } from './index';

const mockRouter = { push: jest.fn(), navigate: jest.fn() };

const mockScreenOptions = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      mockScreenOptions(options);
      return null;
    },
  },
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/api/catalog', () => ({
  ...jest.requireActual('@/lib/api/catalog'),
  catalogApi: { getQuiz: jest.fn() },
}));

jest.mock('@/lib/api/games', () => ({
  ...jest.requireActual('@/lib/api/games'),
  gamesApi: { startSolo: jest.fn() },
}));
jest.mock('@/lib/games/active-game-storage', () => ({
  activeGameStorage: {
    read: jest.fn().mockResolvedValue(null),
    write: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  },
}));

const getQuiz = jest.mocked(catalogApi.getQuiz);
const startSolo = jest.mocked(gamesApi.startSolo);

beforeEach(() => {
  jest.clearAllMocks();
  __resetActiveGameForTests();
  useAuthStore.setState({ status: 'signedOut', user: null });
});

describe('QuizScreen', () => {
  it('describes a solo quiz', async () => {
    getQuiz.mockResolvedValue(quizDetail());
    await renderWithQuery(<QuizScreen slug="world-capitals" />);

    expect(await screen.findByRole('header', { name: 'World Capitals' })).toBeOnTheScreen();
    expect(getQuiz).toHaveBeenCalledWith('world-capitals', expect.anything());
    expect(mockScreenOptions).toHaveBeenLastCalledWith({ title: 'World Capitals' });
    expect(screen.getByText('By Hangster')).toBeOnTheScreen();
    expect(screen.getByText('Classic quiz')).toBeOnTheScreen();
    expect(screen.getByText('Name the capital city of each country.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Questions: 10')).toBeOnTheScreen();
    expect(screen.getByLabelText('Duration: ~3 min')).toBeOnTheScreen();
    expect(screen.getByLabelText('Players: Solo or group')).toBeOnTheScreen();
    // Never played yet: no play count rather than a made-up one.
    expect(screen.queryByLabelText(/^Plays:/)).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Play solo' })).toBeEnabled();
  });

  it('keeps the quiz on screen when a background refresh fails', async () => {
    getQuiz.mockResolvedValueOnce(quizDetail()).mockRejectedValueOnce(new NetworkError('offline'));
    const { queryClient } = await renderWithQuery(<QuizScreen slug="world-capitals" />);
    expect(await screen.findByRole('header', { name: 'World Capitals' })).toBeOnTheScreen();

    await act(async () => {
      await queryClient.refetchQueries();
      await new Promise((resolve) => setTimeout(resolve, 0)); // TanStack notifies on the next tick
    });

    expect(getQuiz).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('header', { name: 'World Capitals' })).toBeOnTheScreen();
    expect(screen.queryByText(/^Can't reach Hangster/)).not.toBeOnTheScreen();
  });

  it('shows not found when an open quiz is removed, and drops it from every list', async () => {
    getQuiz
      .mockResolvedValueOnce(quizDetail())
      .mockRejectedValueOnce(
        new ApiError(404, { error: { code: 'not_found', message: 'Not found.' } }),
      );
    const { queryClient } = await renderWithQuery(<QuizScreen slug="world-capitals" />);
    expect(await screen.findByRole('header', { name: 'World Capitals' })).toBeOnTheScreen();
    // Shelves and a search result loaded earlier still list the quiz.
    const other = quizCard({ slug: 'movie-night-trivia', title: 'Movie Night Trivia' });
    queryClient.setQueryData<DiscoverFeed>(catalogKeys.discover(), {
      featured: [quizCard(), other],
      party: [],
      trending: [quizCard()],
      new: [other, quizCard()],
      categories: [],
    });
    queryClient.setQueryData(catalogKeys.quizzes({ q: 'capital' }), {
      pageParams: [1],
      pages: [page([quizCard()])],
    });

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: catalogKeys.quiz('world-capitals') });
      await new Promise((resolve) => setTimeout(resolve, 0)); // TanStack notifies on the next tick
    });

    expect(screen.getByRole('header', { name: 'Quiz not found' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Play solo' })).not.toBeOnTheScreen();
    const feed = queryClient.getQueryData<DiscoverFeed>(catalogKeys.discover());
    expect(feed?.featured.map((quiz) => quiz.slug)).toEqual(['movie-night-trivia']);
    expect(feed?.trending).toEqual([]);
    expect(feed?.new.map((quiz) => quiz.slug)).toEqual(['movie-night-trivia']);
    const search = queryClient.getQueryData<InfiniteData<Page<QuizCard>>>(
      catalogKeys.quizzes({ q: 'capital' }),
    );
    expect(search?.pages[0].results).toEqual([]);
  });

  it('starts a solo game and opens it', async () => {
    getQuiz.mockResolvedValue(quizDetail());
    startSolo.mockResolvedValue({ player_token: 'token', game: activeGame({ id: 'g7' }) });
    useAuthStore.setState({ status: 'signedIn', user: null });
    const user = userEvent.setup();
    await renderWithQuery(<QuizScreen slug="world-capitals" />);

    await user.press(await screen.findByRole('button', { name: 'Play solo' }));

    expect(startSolo).toHaveBeenCalledWith('world-capitals', { signedIn: true });
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/play/[id]', params: { id: 'g7' } });
    expect(useActiveGameStore.getState().game).toEqual({
      id: 'g7',
      token: 'token',
      quizTitle: 'World Capitals',
    });
  });

  it('shows why a game could not start', async () => {
    getQuiz.mockResolvedValue(quizDetail());
    startSolo.mockRejectedValue(
      new ApiError(400, { error: { code: 'not_solo_playable', message: 'x' } }),
    );
    const user = userEvent.setup();
    await renderWithQuery(<QuizScreen slug="world-capitals" />);

    await user.press(await screen.findByRole('button', { name: 'Play solo' }));

    expect(await screen.findByText('This game needs a group of players.')).toBeOnTheScreen();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('offers party games only with friends, once their live play exists', async () => {
    getQuiz.mockResolvedValue(
      quizDetail({
        slug: 'most-likely-to-friends',
        title: 'Most Likely To: Friends Edition',
        game_mode: 'most_likely_to',
        is_social: true,
        is_solo_playable: false,
        is_live_playable: false,
        min_players: 3,
        play_count: 1250,
        is_official: false,
        author: {
          username: 'nazanin',
          display_name: 'Nazanin',
          avatar: { key: 'fox', emoji: '🦊', color: '#F97316' },
        },
      }),
    );
    const user = userEvent.setup();
    await renderWithQuery(<QuizScreen slug="most-likely-to-friends" />);

    expect(await screen.findByText('By Nazanin')).toBeOnTheScreen();
    expect(screen.getByLabelText('Players: 3+ players')).toBeOnTheScreen();
    expect(screen.getByLabelText('Plays: 1,250')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Play solo' })).not.toBeOnTheScreen();
    expect(screen.getByText('Live games of this kind are coming soon.')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Play with friends' }));

    expect(screen.getByRole('button', { name: 'Play with friends' })).toBeDisabled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('opens the quiz category', async () => {
    getQuiz.mockResolvedValue(quizDetail());
    const user = userEvent.setup();
    await renderWithQuery(<QuizScreen slug="world-capitals" />);

    await user.press(await screen.findByRole('button', { name: 'Category: Geography' }));

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/category/[slug]',
      params: { slug: 'geography' },
    });
  });

  it('shows a not-found page for private or missing quizzes', async () => {
    getQuiz.mockRejectedValue(
      new ApiError(404, { error: { code: 'not_found', message: 'Not found.' } }),
    );
    const user = userEvent.setup();
    await renderWithQuery(<QuizScreen slug="secret" />);

    expect(await screen.findByRole('header', { name: 'Quiz not found' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Browse quizzes' }));

    expect(mockRouter.navigate).toHaveBeenCalledWith('/discover');
  });
});
