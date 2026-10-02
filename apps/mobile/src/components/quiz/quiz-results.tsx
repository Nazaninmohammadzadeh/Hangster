import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { LoadError } from '@/components/load-error';
import { QuizRow } from '@/components/quiz/quiz-row';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useQuizList } from '@/hooks/use-catalog';
import { useTheme } from '@/hooks/use-theme';
import type { QuizFilters } from '@/lib/api/catalog';

type QuizResultsProps = {
  filters: QuizFilters;
  /** Rendered above the results and scrolled with them (filters, intro). */
  header?: ReactElement;
  emptyMessage: string;
  /** Shown as a "Clear filters" action when nothing matches. */
  onClearFilters?: () => void;
  onOpenQuiz: (slug: string) => void;
  contentInsetBottom?: number;
};

/** Paginated quiz list with loading, error, empty and load-more states. */
export function QuizResults({
  filters,
  header,
  emptyMessage,
  onClearFilters,
  onOpenQuiz,
  contentInsetBottom = 0,
}: QuizResultsProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const results = useQuizList(filters);
  const quizzes = results.data?.pages.flatMap((page) => page.results) ?? [];
  const total = results.data?.pages[0]?.count;

  const loadMore = () => {
    if (results.hasNextPage && !results.isFetchingNextPage && !results.isFetchNextPageError) {
      void results.fetchNextPage();
    }
  };

  const spinner = <ActivityIndicator color={theme.primary} style={styles.spinner} />;

  return (
    <FlatList
      testID="quiz-results"
      data={quizzes}
      keyExtractor={(quiz) => quiz.id}
      renderItem={({ item }) => <QuizRow quiz={item} onPress={() => onOpenQuiz(item.slug)} />}
      ListHeaderComponent={
        <View style={styles.header}>
          {header}
          {total !== undefined ? (
            <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
              {results.isPlaceholderData
                ? t('discover.updating')
                : t('discover.resultCount', { count: total })}
            </ThemedText>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        results.isPending ? (
          spinner
        ) : results.isError ? (
          <LoadError error={results.error} onRetry={() => void results.refetch()} />
        ) : (
          <View style={styles.empty}>
            <ThemedText themeColor="textSecondary" style={styles.centered}>
              {emptyMessage}
            </ThemedText>
            {onClearFilters ? (
              <Button
                label={t('discover.clearFilters')}
                variant="secondary"
                onPress={onClearFilters}
              />
            ) : null}
          </View>
        )
      }
      ListFooterComponent={
        results.isFetchingNextPage ? (
          spinner
        ) : results.isFetchNextPageError ? (
          <LoadError error={results.error} onRetry={() => void results.fetchNextPage()} />
        ) : null
      }
      onEndReached={loadMore}
      onEndReachedThreshold={0.5}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={[styles.content, { paddingBottom: contentInsetBottom + Spacing.six }]}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
  },
  header: {
    gap: Spacing.three,
    paddingBottom: Spacing.two,
  },
  spinner: {
    marginVertical: Spacing.five,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.five,
  },
  centered: {
    textAlign: 'center',
  },
});
