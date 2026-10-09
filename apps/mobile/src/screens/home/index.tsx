import { useRouter } from 'expo-router';
import { useState, type PropsWithChildren } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ContinueGameCard } from '@/components/continue-game-card';
import { LoadError } from '@/components/load-error';
import { Notice } from '@/components/notice';
import { CategoryTile } from '@/components/quiz/category-tile';
import { QuizShelfCard } from '@/components/quiz/quiz-shelf-card';
import { SystemStatus } from '@/components/system-status';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { SHOW_DIAGNOSTICS } from '@/config/env';
import {
  BottomTabInset,
  MaxContentWidth,
  MinTouchTarget,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useDiscoverFeed, useRefreshCatalogOnFocus } from '@/hooks/use-catalog';
import { useTheme } from '@/hooks/use-theme';
import type { DiscoverFeed, QuizCard } from '@/lib/api/catalog';
import { useAuthStore } from '@/lib/auth/auth-store';

type Navigate = (slug: string) => void;

export function Home() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const user = useAuthStore((state) => state.user);
  const feed = useDiscoverFeed();
  useRefreshCatalogOnFocus();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await feed.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  const openQuiz: Navigate = (slug) => router.push({ pathname: '/quiz/[slug]', params: { slug } });
  const openCategory: Navigate = (slug) =>
    router.push({ pathname: '/category/[slug]', params: { slug } });

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }>
          <View style={styles.hero}>
            <ThemedText type="defaultBold" themeColor="textSecondary">
              {user ? t('home.greetingNamed', { name: user.display_name }) : t('home.greeting')}
            </ThemedText>
            <ThemedText type="display" accessibilityRole="header">
              {t('home.headline')}
            </ThemedText>
          </View>

          <ContinueGameCard />

          <Button label={t('home.join')} onPress={() => router.push('/join')} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('home.search')}
            onPress={() => router.navigate({ pathname: '/discover', params: { focus: 'search' } })}
            style={[
              styles.search,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}>
            <ThemedText themeColor="textSecondary">🔍 {t('home.search')}</ThemedText>
          </Pressable>

          {feed.data ? (
            <>
              {/* A failed refresh keeps what was already loaded on screen. */}
              {feed.isError ? <Notice tone="error" message={t('errors.refreshFailed')} /> : null}
              <Feed feed={feed.data} onOpenQuiz={openQuiz} onOpenCategory={openCategory} />
            </>
          ) : feed.isError ? (
            <LoadError error={feed.error} onRetry={() => void feed.refetch()} />
          ) : (
            <ActivityIndicator color={theme.primary} style={styles.loader} />
          )}

          {SHOW_DIAGNOSTICS ? <SystemStatus /> : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Feed({
  feed,
  onOpenQuiz,
  onOpenCategory,
}: {
  feed: DiscoverFeed;
  onOpenQuiz: Navigate;
  onOpenCategory: Navigate;
}) {
  const { t } = useTranslation();

  if (!feed.new.length && !feed.categories.length) {
    return (
      <Card>
        <ThemedText themeColor="textSecondary">{t('home.empty')}</ThemedText>
      </Card>
    );
  }

  return (
    <>
      <Shelf title={t('home.sections.featured')} quizzes={feed.featured} onOpenQuiz={onOpenQuiz} />
      <Shelf title={t('home.sections.party')} quizzes={feed.party} onOpenQuiz={onOpenQuiz} />
      {feed.categories.length ? (
        <Section title={t('home.sections.categories')}>
          <View style={styles.grid}>
            {feed.categories.map((category) => (
              <CategoryTile
                key={category.slug}
                category={category}
                onPress={() => onOpenCategory(category.slug)}
              />
            ))}
          </View>
        </Section>
      ) : null}
      <Shelf title={t('home.sections.trending')} quizzes={feed.trending} onOpenQuiz={onOpenQuiz} />
      <Shelf title={t('home.sections.new')} quizzes={feed.new} onOpenQuiz={onOpenQuiz} />
    </>
  );
}

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <ThemedText type="subtitle" accessibilityRole="header">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

/** Horizontal row of quizzes; renders nothing when the section is empty. */
function Shelf({
  title,
  quizzes,
  onOpenQuiz,
}: {
  title: string;
  quizzes: QuizCard[];
  onOpenQuiz: Navigate;
}) {
  if (!quizzes.length) {
    return null;
  }
  return (
    <Section title={title}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.shelf}
        contentContainerStyle={styles.shelfRow}>
        {quizzes.map((quiz) => (
          <QuizShelfCard key={quiz.id} quiz={quiz} onPress={() => onOpenQuiz(quiz.slug)} />
        ))}
      </ScrollView>
    </Section>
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
    gap: Spacing.four,
  },
  hero: {
    gap: Spacing.two,
  },
  search: {
    minHeight: MinTouchTarget + 4,
    justifyContent: 'center',
    borderRadius: Radius.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
  },
  loader: {
    marginVertical: Spacing.five,
  },
  section: {
    gap: Spacing.three,
  },
  shelf: {
    marginHorizontal: -Spacing.four,
  },
  shelfRow: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
