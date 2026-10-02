import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { catalogApi, type QuizFilters } from '@/lib/api/catalog';

export const catalogKeys = {
  all: ['catalog'] as const,
  discover: () => [...catalogKeys.all, 'discover'] as const,
  categories: () => [...catalogKeys.all, 'categories'] as const,
  quizzes: (filters: QuizFilters) => [...catalogKeys.all, 'quizzes', filters] as const,
  quiz: (slug: string) => [...catalogKeys.all, 'quiz', slug] as const,
};

export function useDiscoverFeed() {
  return useQuery({
    queryKey: catalogKeys.discover(),
    queryFn: ({ signal }) => catalogApi.discover(signal),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: catalogKeys.categories(),
    queryFn: ({ signal }) => catalogApi.categories(signal),
    staleTime: 5 * 60_000,
  });
}

/** Paginated search/browse; keeps showing the previous results while new filters load. */
export function useQuizList(filters: QuizFilters) {
  return useInfiniteQuery({
    queryKey: catalogKeys.quizzes(filters),
    queryFn: ({ pageParam, signal }) => catalogApi.listQuizzes(filters, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.next ? lastPageParam + 1 : undefined,
    placeholderData: keepPreviousData,
  });
}

export function useQuiz(slug: string) {
  return useQuery({
    queryKey: catalogKeys.quiz(slug),
    queryFn: ({ signal }) => catalogApi.getQuiz(slug, signal),
  });
}
