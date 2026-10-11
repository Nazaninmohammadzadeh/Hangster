import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ContinueGameCard } from '@/components/continue-game-card';
import { LoadError } from '@/components/load-error';
import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import {
  BottomTabInset,
  MaxContentWidth,
  MinTouchTarget,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useGameHistory } from '@/hooks/use-game';
import { useTheme } from '@/hooks/use-theme';
import type { GameHistoryItem } from '@/lib/api/games';
import { useAuthStore } from '@/lib/auth/auth-store';

/** Games tab: the game in progress, then the account's finished games (live rooms join later). */
export function Games() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const signedIn = useAuthStore((state) => state.status === 'signedIn');
  const history = useGameHistory(signedIn);
  const items = signedIn ? (history.data?.pages.flatMap((page) => page.results) ?? []) : [];

  const loadMore = () => {
    if (history.hasNextPage && !history.isFetchingNextPage && !history.isFetchNextPageError) {
      void history.fetchNextPage();
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <HistoryRow
              item={item}
              onPress={() => router.push({ pathname: '/play/[id]', params: { id: item.id } })}
            />
          )}
          ListHeaderComponent={
            <View style={styles.header}>
              <ThemedText type="title" accessibilityRole="header">
                {t('games.title')}
              </ThemedText>
              <ContinueGameCard />
              {signedIn ? (
                <ThemedText type="subtitle" accessibilityRole="header">
                  {t('games.history')}
                </ThemedText>
              ) : (
                <Card>
                  <ThemedText type="subtitle" accessibilityRole="header">
                    {t('games.guest.title')}
                  </ThemedText>
                  <ThemedText themeColor="textSecondary">{t('games.guest.description')}</ThemedText>
                  <Button label={t('games.guest.signIn')} onPress={() => router.push('/sign-in')} />
                </Card>
              )}
            </View>
          }
          ListEmptyComponent={
            !signedIn ? null : history.isPending ? (
              <ActivityIndicator color={theme.primary} style={styles.spinner} />
            ) : history.isError ? (
              <LoadError error={history.error} onRetry={() => void history.refetch()} />
            ) : (
              <View style={styles.empty}>
                <ThemedText themeColor="textSecondary" style={styles.center}>
                  {t('games.empty')}
                </ThemedText>
                <Button
                  label={t('games.findQuiz')}
                  variant="secondary"
                  onPress={() => router.navigate('/discover')}
                />
              </View>
            )
          }
          ListFooterComponent={
            history.isFetchingNextPage ? (
              <ActivityIndicator color={theme.primary} style={styles.spinner} />
            ) : null
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          contentContainerStyle={styles.content}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

function HistoryRow({ item, onPress }: { item: GameHistoryItem; onPress: () => void }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const result = !item.scored
    ? t('games.historyVotes', { count: item.question_count })
    : t('games.historyItem', {
        correct: item.correct_count,
        count: item.question_count,
        score: new Intl.NumberFormat(i18n.language).format(item.score),
      });
  const date = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(item.finished_at));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.quiz.title}, ${result}, ${date}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: theme.backgroundElement },
      ]}>
      <QuizCoverArt cover={item.quiz.cover} size="sm" />
      <View style={styles.rowText}>
        <ThemedText type="defaultBold" numberOfLines={1}>
          {item.quiz.title}
        </ThemedText>
        <ThemedText type="small">{result}</ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {date}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  header: {
    gap: Spacing.four,
    paddingBottom: Spacing.two,
  },
  spinner: {
    marginVertical: Spacing.five,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
  center: {
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: MinTouchTarget + 24,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    marginHorizontal: -Spacing.two,
    borderRadius: Radius.lg,
  },
  rowText: {
    flex: 1,
    gap: Spacing.half,
  },
});
