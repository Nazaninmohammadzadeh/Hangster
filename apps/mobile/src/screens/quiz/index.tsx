import { useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { LoadError } from '@/components/load-error';
import { Notice } from '@/components/notice';
import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { catalogKeys, useForgetQuizWhenGone, useQuiz } from '@/hooks/use-catalog';
import { useStartSoloGame } from '@/hooks/use-game';
import { useTheme } from '@/hooks/use-theme';
import type { QuizDetail } from '@/lib/api/catalog';
import { ApiError } from '@/lib/api/client';
import { describeError } from '@/lib/api/error-messages';
import { useAuthStore } from '@/lib/auth/auth-store';
import { categoryLabel, durationLabel, modeLabel, playersLabel } from '@/lib/catalog-labels';

export function QuizScreen({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const quiz = useQuiz(slug);
  // Gone (removed, hidden or made private) even if an older copy is still cached.
  const gone = quiz.error instanceof ApiError && quiz.error.status === 404;
  useForgetQuizWhenGone(slug, gone);

  // Otherwise a quiz already on screen stays there if a background refresh fails.
  if (!quiz.data || gone) {
    return (
      <ThemedView style={styles.centered}>
        {gone ? (
          <NotFound />
        ) : !quiz.isError ? (
          <ActivityIndicator color={theme.primary} accessibilityLabel={t('common.loading')} />
        ) : (
          <LoadError error={quiz.error} onRetry={() => void quiz.refetch()} />
        )}
      </ThemedView>
    );
  }
  return (
    <>
      {/* Header title for context (and the back button's label on iOS). */}
      <Stack.Screen options={{ title: quiz.data.title }} />
      <QuizDetails quiz={quiz.data} />
    </>
  );
}

function NotFound() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <View style={styles.notFound}>
      <ThemedText style={styles.notFoundEmoji} accessibilityElementsHidden>
        🔍
      </ThemedText>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.textCenter}>
        {t('quiz.notFound.title')}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.textCenter}>
        {t('quiz.notFound.description')}
      </ThemedText>
      <Button label={t('quiz.notFound.action')} onPress={() => router.navigate('/discover')} />
    </View>
  );
}

function QuizDetails({ quiz }: { quiz: QuizDetail }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const category = categoryLabel(t, quiz.category);

  const stats = [
    { key: 'questions', label: t('quiz.stats.questions'), value: String(quiz.question_count) },
    {
      key: 'duration',
      label: t('quiz.stats.duration'),
      value: durationLabel(t, quiz.estimated_duration_seconds),
    },
    { key: 'players', label: t('quiz.stats.players'), value: playersLabel(t, quiz) },
    // Real numbers only: a quiz nobody played yet shows no play count at all.
    ...(quiz.play_count > 0
      ? [
          {
            key: 'plays',
            label: t('quiz.stats.plays'),
            value: new Intl.NumberFormat(i18n.language).format(quiz.play_count),
          },
        ]
      : []),
  ];

  return (
    <ThemedView style={styles.container}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}>
        <QuizCoverArt cover={quiz.cover} size="lg" />

        <View style={styles.badges}>
          <View style={[styles.badge, { backgroundColor: theme.backgroundSelected }]}>
            <ThemedText type="smallBold">{modeLabel(t, quiz.game_mode)}</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('quiz.openCategory', { name: category })}
            onPress={() =>
              router.push({ pathname: '/category/[slug]', params: { slug: quiz.category.slug } })
            }
            style={[styles.badge, styles.categoryBadge, { borderColor: theme.border }]}>
            <ThemedText type="smallBold">
              {quiz.category.emoji} {category}
            </ThemedText>
          </Pressable>
        </View>

        <View style={styles.heading}>
          <ThemedText type="title" accessibilityRole="header">
            {quiz.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {quiz.author
              ? t('quiz.byAuthor', { name: quiz.author.display_name })
              : t('quiz.byHangster')}
          </ThemedText>
        </View>

        {quiz.description ? <ThemedText>{quiz.description}</ThemedText> : null}

        <View
          style={[
            styles.stats,
            { backgroundColor: theme.backgroundElement, borderColor: theme.border },
          ]}>
          {stats.map((stat) => (
            <View
              key={stat.key}
              accessible
              accessibilityLabel={`${stat.label}: ${stat.value}`}
              style={styles.stat}>
              <ThemedText type="defaultBold" style={styles.textCenter} numberOfLines={2}>
                {stat.value}
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary" style={styles.textCenter}>
                {stat.label}
              </ThemedText>
            </View>
          ))}
        </View>

        <View style={styles.play}>
          {quiz.is_solo_playable ? <PlaySolo slug={quiz.slug} /> : null}
          <Button
            label={t('quiz.playWithFriends')}
            variant={quiz.is_solo_playable ? 'secondary' : 'primary'}
            disabled={!quiz.is_live_playable}
            onPress={() => router.push({ pathname: '/host/[slug]', params: { slug: quiz.slug } })}
          />
          <ThemedText type="caption" themeColor="textSecondary" style={styles.textCenter}>
            {quiz.is_live_playable ? t('quiz.playWithFriendsHint') : t('quiz.liveComingSoon')}
          </ThemedText>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

function PlaySolo({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status === 'signedIn');
  const queryClient = useQueryClient();
  const start = useStartSoloGame();

  const play = () =>
    start.mutate(
      { quizSlug: slug, signedIn },
      {
        onSuccess: ({ game }) => router.push({ pathname: '/play/[id]', params: { id: game.id } }),
        onError: (error) => {
          if (error instanceof ApiError && error.status === 404) {
            // Removed since this page loaded: reload it, which shows "Quiz not found".
            void queryClient.invalidateQueries({ queryKey: catalogKeys.quiz(slug) });
          }
        },
      },
    );

  return (
    <>
      <Button label={t('quiz.playSolo')} loading={start.isPending} onPress={play} />
      {start.isError ? <Notice tone="error" message={describeError(start.error, t)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  badge: {
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    justifyContent: 'center',
  },
  categoryBadge: {
    borderWidth: 1,
    minHeight: MinTouchTarget - 12,
  },
  heading: {
    gap: Spacing.one,
  },
  stats: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.three,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.half,
    paddingHorizontal: Spacing.one,
  },
  play: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  notFound: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignItems: 'center',
    gap: Spacing.three,
  },
  notFoundEmoji: {
    fontSize: 48,
    lineHeight: 58,
  },
  textCenter: {
    textAlign: 'center',
  },
});
