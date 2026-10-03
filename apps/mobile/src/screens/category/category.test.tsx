import '@/i18n';

import { screen, userEvent } from '@testing-library/react-native';

import { catalogApi } from '@/lib/api/catalog';
import { geography, page, party, quizCard } from '@/lib/api/catalog-fixtures';
import { renderWithQuery } from '@/lib/test-utils';

import { CategoryScreen } from './index';

const mockRouter = { push: jest.fn() };
const mockScreenOptions = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: () => {},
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
  catalogApi: { listQuizzes: jest.fn(), categories: jest.fn() },
}));

const listQuizzes = jest.mocked(catalogApi.listQuizzes);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(catalogApi.categories).mockResolvedValue([geography, party]);
});

describe('CategoryScreen', () => {
  it('shows the category and its quizzes in the chosen order', async () => {
    listQuizzes.mockResolvedValue(page([quizCard()]));
    const user = userEvent.setup();
    await renderWithQuery(<CategoryScreen slug="geography" />);

    expect(await screen.findByRole('header', { name: 'Geography' })).toBeOnTheScreen();
    expect(screen.getByText('Countries, capitals and the world map.')).toBeOnTheScreen();
    expect(mockScreenOptions).toHaveBeenLastCalledWith({ title: 'Geography' });
    expect(await screen.findByText('1 quiz')).toBeOnTheScreen();
    expect(listQuizzes).toHaveBeenLastCalledWith(
      { category: 'geography', ordering: 'trending' },
      1,
      expect.anything(),
    );

    await user.press(screen.getByRole('radio', { name: 'New' }));
    await user.press(screen.getByRole('button', { name: /^World Capitals,/ }));

    expect(listQuizzes).toHaveBeenLastCalledWith(
      { category: 'geography', ordering: 'new' },
      1,
      expect.anything(),
    );
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/quiz/[slug]',
      params: { slug: 'world-capitals' },
    });
  });

  it('says when a category has nothing to play', async () => {
    listQuizzes.mockResolvedValue(page([]));
    await renderWithQuery(<CategoryScreen slug="empty" />);

    expect(await screen.findByText('Nothing to play in this category yet.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeOnTheScreen();
  });
});
