import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect } from 'react';

import {
  catalogApi,
  type DiscoverFeed,
  type Page,
  type QuizCard,
  type QuizFilters,
} from '@/lib/api/catalog';

export const catalogKeys = {
  all: ['catalog'] as const,
  discover: () => [...catalogKeys.all, 'discover'] as const,
  categories: () => [...catalogKeys.all, 'categories'] as const,
  quizLists: () => [...catalogKeys.all, 'quizzes'] as const,
  quizzes: (filters: QuizFilters) => [...catalogKeys.quizLists(), filters] as const,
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

/**
 * A quiz turned out to be gone (removed, hidden or made private): drop it from every list
 * already on screen right away, then reload the lists for accurate counts and shelves.
 */
export function forgetQuiz(queryClient: QueryClient, slug: string): void {
  const keep = (quiz: QuizCard) => quiz.slug !== slug;
  queryClient.setQueryData<DiscoverFeed>(catalogKeys.discover(), (feed) =>
    feed
      ? {
          ...feed,
          featured: feed.featured.filter(keep),
          party: feed.party.filter(keep),
          trending: feed.trending.filter(keep),
          new: feed.new.filter(keep),
        }
      : feed,
  );
  queryClient.setQueriesData<InfiniteData<Page<QuizCard>>>(
    { queryKey: catalogKeys.quizLists() },
    (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({ ...page, results: page.results.filter(keep) })),
          }
        : data,
  );
  void queryClient.invalidateQueries({
    queryKey: catalogKeys.all,
    predicate: (query) => query.queryKey[1] !== 'quiz', // the quiz itself already answered 404
  });
}

/** Calls `forgetQuiz` once when `gone` becomes true. */
export function useForgetQuizWhenGone(slug: string, gone: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (gone) {
      forgetQuiz(queryClient, slug);
    }
  }, [gone, slug, queryClient]);
}

/**
 * Tabs stay mounted, so coming back to one doesn't reload it: refresh catalog data that
 * is out of date (older than the 30 s stale time) whenever the screen comes into view.
 */
export function useRefreshCatalogOnFocus(): void {
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      void queryClient.refetchQueries(
        { queryKey: catalogKeys.all, stale: true, type: 'active' },
        { cancelRefetch: false }, // a request already running (e.g. the first load) is enough
      );
    }, [queryClient]),
  );
}
