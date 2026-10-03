import '@/i18n';

import { act, screen, userEvent, waitFor } from '@testing-library/react-native';

import { catalogApi, type DiscoverFeed } from '@/lib/api/catalog';
import { geography, party, quizCard } from '@/lib/api/catalog-fixtures';
import { NetworkError } from '@/lib/api/client';
import { useAuthStore } from '@/lib/auth/auth-store';
import { renderWithQuery } from '@/lib/test-utils';

import { Home } from './index';

const mockRouter = { push: jest.fn(), navigate: jest.fn() };
/** The screen's latest focus callback: calling it simulates coming back to the tab. */
const mockFocus: { effect: (() => void) | null } = { effect: null };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => {
    mockFocus.effect = effect;
  },
}));
jest.mock('@/components/system-status', () => ({ SystemStatus: () => null }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/api/catalog', () => ({
  ...jest.requireActual('@/lib/api/catalog'),
  catalogApi: { discover: jest.fn() },
}));

const discover = jest.mocked(catalogApi.discover);

const partyGame = quizCard({
  slug: 'would-you-rather-party',
  title: 'Would You Rather: Party Edition',
  game_mode: 'would_you_rather',
  question_count: 12,
  category: party,
});

const feed: DiscoverFeed = {
  featured: [quizCard()],
  party: [partyGame],
  trending: [],
  new: [partyGame, quizCard()],
  categories: [geography, party],
};

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ status: 'signedOut', user: null });
});

describe('Home', () => {
  it('shows the discovery sections and hides empty ones', async () => {
    discover.mockResolvedValue(feed);
    await renderWithQuery(<Home />);

    expect(await screen.findByRole('header', { name: 'Featured' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Play with friends' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Categories' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'New' })).toBeOnTheScreen();
    // Nobody played anything yet: no made-up "trending" shelf.
    expect(screen.queryByRole('header', { name: 'Trending' })).not.toBeOnTheScreen();
    expect(
      screen.getAllByRole('button', {
        name: 'Would You Rather: Party Edition, Would you rather · 12 questions',
      }),
    ).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Geography, 1 quiz' })).toBeOnTheScreen();
  });

  it('opens quizzes, categories and search', async () => {
    discover.mockResolvedValue(feed);
    const user = userEvent.setup();
    await renderWithQuery(<Home />);

    await user.press((await screen.findAllByRole('button', { name: /^World Capitals,/ }))[0]);
    await user.press(screen.getByRole('button', { name: 'Party, 2 quizzes' }));
    await user.press(screen.getByRole('button', { name: 'Search quizzes' }));

    expect(mockRouter.push).toHaveBeenNthCalledWith(1, {
      pathname: '/quiz/[slug]',
      params: { slug: 'world-capitals' },
    });
    expect(mockRouter.push).toHaveBeenNthCalledWith(2, {
      pathname: '/category/[slug]',
      params: { slug: 'party' },
    });
    expect(mockRouter.navigate).toHaveBeenCalledWith({
      pathname: '/discover',
      params: { focus: 'search' },
    });
  });

  it('offers a retry when the feed cannot load', async () => {
    discover.mockRejectedValueOnce(new NetworkError('offline')).mockResolvedValueOnce(feed);
    const user = userEvent.setup();
    await renderWithQuery(<Home />);

    expect(
      await screen.findByText("Can't reach Hangster. Check your connection and try again."),
    ).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('header', { name: 'Featured' })).toBeOnTheScreen();
  });

  it('keeps the shelves on screen when a refresh fails', async () => {
    discover.mockResolvedValueOnce(feed).mockRejectedValueOnce(new NetworkError('offline'));
    const { queryClient } = await renderWithQuery(<Home />);
    expect(await screen.findByRole('header', { name: 'Featured' })).toBeOnTheScreen();

    await act(async () => {
      await queryClient.refetchQueries(); // what pull-to-refresh does
    });

    expect(await screen.findByText(/^Couldn't refresh\./)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Featured' })).toBeOnTheScreen();
  });

  it('reloads out-of-date shelves when the tab comes back into view', async () => {
    const archived = { ...feed, featured: [], new: [partyGame] }; // World Capitals was archived
    discover.mockResolvedValueOnce(feed).mockResolvedValueOnce(archived);
    await renderWithQuery(<Home />);
    expect(
      (await screen.findAllByRole('button', { name: /^World Capitals,/ })).length,
    ).toBeGreaterThan(0);

    await act(async () => {
      mockFocus.effect?.(); // back on the Home tab; test data is always stale
    });

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^World Capitals,/ })).not.toBeOnTheScreen(),
    );
    expect(discover).toHaveBeenCalledTimes(2);
  });

  it('says so when there is nothing to play yet', async () => {
    discover.mockResolvedValue({ featured: [], party: [], trending: [], new: [], categories: [] });
    await renderWithQuery(<Home />);

    expect(
      await screen.findByText('Nothing to play yet. New quizzes are on their way.'),
    ).toBeOnTheScreen();
  });
});
