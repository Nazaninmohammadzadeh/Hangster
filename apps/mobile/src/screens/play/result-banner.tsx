import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameOption, Outcome, QuestionResult } from '@/lib/api/games';

const LOOK: Record<Outcome, { symbol: string; titleKey: string; color: ThemeColor }> = {
  correct: { symbol: '✅', titleKey: 'play.correct', color: 'success' },
  wrong: { symbol: '❌', titleKey: 'play.wrong', color: 'danger' },
  timeout: { symbol: '⏰', titleKey: 'play.timeUp', color: 'warning' },
  voted: { symbol: '🗳️', titleKey: 'play.voted', color: 'primary' },
};

type ResultBannerProps = {
  options: GameOption[];
  /** Null while the device's countdown ran out but the server hasn't confirmed yet. */
  result: QuestionResult | null;
};

/** The moment after a question: correct (+points), wrong or time's up, and the right answer. */
export function ResultBanner({ options, result }: ResultBannerProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const look = LOOK[result?.outcome ?? 'timeout'];
  const answer = options.find((option) => option.id === result?.correct_option)?.text;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        { borderColor: theme[look.color], backgroundColor: theme.background },
      ]}>
      <View style={styles.titleRow}>
        <ThemedText type="subtitle" importantForAccessibility="no">
          {look.symbol}
        </ThemedText>
        <ThemedText type="subtitle" style={styles.flex}>
          {t(look.titleKey)}
        </ThemedText>
        {result?.outcome === 'correct' ? (
          <ThemedText type="defaultBold" themeColor="success">
            {t('play.pointsEarned', {
              points: new Intl.NumberFormat(i18n.language).format(result.points),
            })}
          </ThemedText>
        ) : null}
      </View>
      {result === null ? (
        <View style={styles.titleRow}>
          <ActivityIndicator color={theme.primary} />
          <ThemedText type="small" themeColor="textSecondary">
            {t('play.checking')}
          </ThemedText>
        </View>
      ) : result.outcome !== 'correct' && answer ? (
        <ThemedText type="small">{t('play.answerWas', { answer })}</ThemedText>
      ) : null}
      {result?.explanation ? (
        <ThemedText type="small" themeColor="textSecondary">
          {result.explanation}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
});
