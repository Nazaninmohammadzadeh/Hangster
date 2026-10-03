import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChipGroup, type ChipOption } from '@/components/chip-group';
import { QuizResults } from '@/components/quiz/quiz-results';
import { SearchField } from '@/components/search-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useCategories, useRefreshCatalogOnFocus } from '@/hooks/use-catalog';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { GAME_MODES, QUIZ_ORDERINGS, type GameMode, type QuizOrdering } from '@/lib/api/catalog';
import { categoryLabel, modeLabel } from '@/lib/catalog-labels';

export const SEARCH_DEBOUNCE_MS = 300;

export function Discover() {
  const { t } = useTranslation();
  const router = useRouter();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const inputRef = useRef<TextInput>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<GameMode | ''>('');
  const [category, setCategory] = useState('');
  const [ordering, setOrdering] = useState<QuizOrdering>('trending');
  const query = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);
  const categories = useCategories();
  useRefreshCatalogOnFocus();

  // Home's search bar opens this tab with ?focus=search.
  useEffect(() => {
    if (focus) {
      inputRef.current?.focus();
      router.setParams({ focus: undefined });
    }
  }, [focus, router]);

  const modeOptions: ChipOption<GameMode | ''>[] = [
    { value: '', label: t('common.all') },
    ...GAME_MODES.map((value) => ({ value, label: modeLabel(t, value) })),
  ];
  const categoryOptions: ChipOption<string>[] = [
    { value: '', label: t('common.all') },
    ...(categories.data ?? []).map((item) => ({
      value: item.slug,
      label: `${item.emoji} ${categoryLabel(t, item)}`,
    })),
  ];
  const orderingOptions: ChipOption<QuizOrdering>[] = QUIZ_ORDERINGS.map((value) => ({
    value,
    label: t(`orderings.${value}`),
  }));

  const hasFilters = Boolean(text.trim() || mode || category);
  const clearFilters = () => {
    setText('');
    setMode('');
    setCategory('');
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <View style={styles.top}>
          <ThemedText type="title" accessibilityRole="header">
            {t('discover.title')}
          </ThemedText>
          <SearchField
            ref={inputRef}
            label={t('discover.searchLabel')}
            placeholder={t('discover.searchPlaceholder')}
            value={text}
            onChangeText={setText}
          />
        </View>
        <QuizResults
          filters={{
            q: query || undefined,
            mode: mode || undefined,
            category: category || undefined,
            ordering,
          }}
          header={
            <View style={styles.filters}>
              <ChipGroup
                label={t('discover.modeFilter')}
                options={modeOptions}
                value={mode}
                onChange={setMode}
              />
              {categoryOptions.length > 1 ? (
                <ChipGroup
                  label={t('discover.categoryFilter')}
                  options={categoryOptions}
                  value={category}
                  onChange={setCategory}
                />
              ) : null}
              <ChipGroup
                label={t('discover.orderingFilter')}
                options={orderingOptions}
                value={ordering}
                onChange={setOrdering}
              />
            </View>
          }
          emptyMessage={t('discover.noResults')}
          onClearFilters={hasFilters ? clearFilters : undefined}
          onOpenQuiz={(slug) => router.push({ pathname: '/quiz/[slug]', params: { slug } })}
          contentInsetBottom={BottomTabInset}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  top: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
  },
  filters: {
    gap: Spacing.two,
  },
});
