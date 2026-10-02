import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { QuizCard } from '@/lib/api/catalog';
import { modeLabel } from '@/lib/catalog-labels';

type QuizShelfCardProps = {
  quiz: QuizCard;
  onPress: () => void;
};

/** Card for the horizontal shelves on Home (Featured, Play with friends, …). */
export function QuizShelfCard({ quiz, onPress }: QuizShelfCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const meta = t('quiz.cardMeta', {
    mode: modeLabel(t, quiz.game_mode),
    count: quiz.question_count,
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${quiz.title}, ${meta}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        pressed && styles.pressed,
      ]}>
      <QuizCoverArt cover={quiz.cover} size="md" />
      <View style={styles.text}>
        <ThemedText type="defaultBold" numberOfLines={2}>
          {quiz.title}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
          {meta}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 184,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  text: {
    gap: Spacing.half,
    paddingHorizontal: Spacing.one,
    paddingBottom: Spacing.one,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
