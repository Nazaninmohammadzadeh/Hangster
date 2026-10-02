import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { QuizCard } from '@/lib/api/catalog';
import { categoryLabel, modeLabel } from '@/lib/catalog-labels';

type QuizRowProps = {
  quiz: QuizCard;
  onPress: () => void;
};

/** One search/browse result. */
export function QuizRow({ quiz, onPress }: QuizRowProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const meta = t('quiz.rowMeta', {
    category: categoryLabel(t, quiz.category),
    mode: modeLabel(t, quiz.game_mode),
    count: quiz.question_count,
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${quiz.title}, ${meta}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: theme.backgroundElement },
      ]}>
      <QuizCoverArt cover={quiz.cover} size="sm" />
      <View style={styles.text}>
        <ThemedText type="defaultBold" numberOfLines={2}>
          {quiz.title}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
          {meta}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  text: {
    flex: 1,
    gap: Spacing.half,
  },
});
