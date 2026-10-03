import '@/i18n';

import { fireEvent, screen, userEvent } from '@testing-library/react-native';

import { catalogApi } from '@/lib/api/catalog';
import { geography, page, party, quizCard } from '@/lib/api/catalog-fixtures';
import { renderWithQuery } from '@/lib/test-utils';

import { Discover } from './index';

const mockRouter = { push: jest.fn(), setParams: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => {},
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/api/catalog', () => ({
  ...jest.requireActual('@/lib/api/catalog'),
  catalogApi: { listQuizzes: jest.fn(), categories: jest.fn() },
}));

const listQuizzes = jest.mocked(catalogApi.listQuizzes);
const movieNight = quizCard({ slug: 'movie-night-trivia', title: 'Movie Night Trivia' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(catalogApi.categories).mockResolvedValue([geography, party]);
});

describe('Discover', () => {
  it('lists quizzes and searches as you type, debounced', async () => {
    listQuizzes.mockImplementation(async (filters) =>
      filters.q ? page([quizCard()]) : page([quizCard(), movieNight]),
    );
    const user = userEvent.setup();
    await renderWithQuery(<Discover />);

    expect(await screen.findByText('2 quizzes')).toBeOnTheScreen();
    expect(listQuizzes).toHaveBeenLastCalledWith({ ordering: 'trending' }, 1, expect.anything());

    await user.type(screen.getByLabelText('Search quizzes'), 'capitals');

    expect(await screen.findByText('1 quiz')).toBeOnTheScreen();
    expect(listQuizzes).toHaveBeenLastCalledWith(
      { q: 'capitals', ordering: 'trending' },
      1,
      expect.anything(),
    );
    // One request for the finished word, not one per keystroke.
    expect(listQuizzes.mock.calls.filter(([filters]) => filters.q)).toHaveLength(1);

    await user.press(screen.getByRole('button', { name: /^World Capitals,/ }));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/quiz/[slug]',
      params: { slug: 'world-capitals' },
    });
  });

  it('filters by mode, category and order, and clears filters when nothing matches', async () => {
    listQuizzes.mockImplementation(async (filters) =>
      filters.mode === 'most_likely_to' ? page([]) : page([quizCard()]),
    );
    const user = userEvent.setup();
    await renderWithQuery(<Discover />);
    await screen.findByText('1 quiz');

    await user.press(screen.getByRole('radio', { name: '🌍 Geography' }));
    await user.press(screen.getByRole('radio', { name: 'Popular' }));
    await user.press(screen.getByRole('radio', { name: 'Most likely to' }));

    expect(await screen.findByText('No quizzes match your search.')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Most likely to' })).toBeChecked();
    expect(listQuizzes).toHaveBeenLastCalledWith(
      { mode: 'most_likely_to', category: 'geography', ordering: 'popular' },
      1,
      expect.anything(),
    );

    await user.press(screen.getByRole('button', { name: 'Clear filters' }));

    expect(await screen.findByText('1 quiz')).toBeOnTheScreen();
    expect(listQuizzes).toHaveBeenLastCalledWith({ ordering: 'popular' }, 1, expect.anything());
  });

  it('loads the next page at the end of the list', async () => {
    listQuizzes.mockImplementation(async (_filters, pageNumber = 1) =>
      pageNumber === 1
        ? page([quizCard()], 'http://backend/api/quizzes/?page=2', 2)
        : page([movieNight], null, 2),
    );
    await renderWithQuery(<Discover />);
    await screen.findByText('2 quizzes');
    expect(screen.queryByRole('button', { name: /^Movie Night Trivia,/ })).not.toBeOnTheScreen();

    await fireEvent(screen.getByTestId('quiz-results'), 'onEndReached');

    expect(await screen.findByRole('button', { name: /^Movie Night Trivia,/ })).toBeOnTheScreen();
    expect(listQuizzes).toHaveBeenLastCalledWith({ ordering: 'trending' }, 2, expect.anything());
  });
});
