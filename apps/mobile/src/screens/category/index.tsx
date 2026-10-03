import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChipGroup, type ChipOption } from '@/components/chip-group';
import { QuizResults } from '@/components/quiz/quiz-results';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Radius, Spacing } from '@/constants/theme';
import { useCategories, useRefreshCatalogOnFocus } from '@/hooks/use-catalog';
import { QUIZ_ORDERINGS, type QuizOrdering } from '@/lib/api/catalog';
import { categoryLabel } from '@/lib/catalog-labels';

export function CategoryScreen({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const categories = useCategories();
  useRefreshCatalogOnFocus();
  const category = categories.data?.find((item) => item.slug === slug);
  const [ordering, setOrdering] = useState<QuizOrdering>('trending');
  const title = category ? categoryLabel(t, category) : '';

  const orderingOptions: ChipOption<QuizOrdering>[] = QUIZ_ORDERINGS.map((value) => ({
    value,
    label: t(`orderings.${value}`),
  }));

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title }} />
      <QuizResults
        filters={{ category: slug, ordering }}
        header={
          <View style={styles.header}>
            {category ? (
              <View style={styles.intro}>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.emoji, { backgroundColor: category.color }]}>
                  <Text style={styles.emojiText}>{category.emoji}</Text>
                </View>
                <View style={styles.introText}>
                  <ThemedText type="title" accessibilityRole="header">
                    {title}
                  </ThemedText>
                  {category.description ? (
                    <ThemedText themeColor="textSecondary">{category.description}</ThemedText>
                  ) : null}
                </View>
              </View>
            ) : null}
            <ChipGroup
              label={t('discover.orderingFilter')}
              options={orderingOptions}
              value={ordering}
              onChange={setOrdering}
            />
          </View>
        }
        emptyMessage={t('category.empty')}
        onOpenQuiz={(quizSlug) =>
          router.push({ pathname: '/quiz/[slug]', params: { slug: quizSlug } })
        }
        contentInsetBottom={insets.bottom}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    gap: Spacing.three,
    paddingTop: Spacing.four,
  },
  intro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  emoji: {
    width: 64,
    height: 64,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 32,
    lineHeight: 40,
  },
  introText: {
    flex: 1,
    gap: Spacing.one,
  },
});
