import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameState, ReviewItem } from '@/lib/api/games';

type GameSummaryProps = {
  game: GameState & { summary: NonNullable<GameState['summary']> };
  onPlayAgain: (() => void) | null;
  playAgainPending: boolean;
  playAgainError: string | null;
  onDone: () => void;
};

export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Final score, correct answers, time and a question-by-question review. */
export function GameSummary({
  game,
  onPlayAgain,
  playAgainPending,
  playAgainError,
  onDone,
}: GameSummaryProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { summary } = game;

  return (
    <View style={styles.container}>
      <QuizCoverArt cover={game.quiz.cover} size="md" />
      <View style={styles.heading}>
        <ThemedText type="title" accessibilityRole="header">
          {t('play.finished')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{game.quiz.title}</ThemedText>
      </View>

      <View
        accessible
        style={[
          styles.scoreCard,
          { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        ]}>
        <ThemedText type="display" style={styles.center}>
          {new Intl.NumberFormat(i18n.language).format(summary.score)}
        </ThemedText>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
          {t('play.points')}
        </ThemedText>
        <ThemedText style={styles.center}>
          {t('play.summary', {
            correct: summary.correct_count,
            count: summary.question_count,
            duration: formatDuration(summary.duration_seconds),
          })}
        </ThemedText>
      </View>

      {playAgainError ? <Notice tone="error" message={playAgainError} /> : null}
      <View style={styles.actions}>
        {onPlayAgain ? (
          <Button label={t('play.playAgain')} loading={playAgainPending} onPress={onPlayAgain} />
        ) : null}
        <Button label={t('play.done')} variant="secondary" onPress={onDone} />
      </View>

      <View style={styles.review}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {t('play.review')}
        </ThemedText>
        {summary.questions.map((item) => (
          <ReviewRow key={item.number} item={item} />
        ))}
      </View>
    </View>
  );
}

function ReviewRow({ item }: { item: ReviewItem }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const textOf = (id: string | null) => item.options.find((option) => option.id === id)?.text;
  const symbol = { correct: '✓', wrong: '✕', timeout: '⏰', voted: '•' }[item.outcome];
  const color = {
    correct: 'success',
    wrong: 'danger',
    timeout: 'warning',
    voted: 'textSecondary',
  } as const;

  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      <ThemedText type="defaultBold">
        {item.number}. {item.text}
      </ThemedText>
      <ThemedText type="small" themeColor={color[item.outcome]}>
        {symbol}{' '}
        {item.outcome === 'timeout'
          ? t('play.noAnswer')
          : t('play.yourAnswer', { answer: textOf(item.selected_option) ?? '' })}
        {item.points > 0 ? `  +${item.points}` : ''}
      </ThemedText>
      {item.outcome !== 'correct' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('play.correctAnswer', { answer: textOf(item.correct_option) ?? '' })}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  heading: {
    gap: Spacing.half,
  },
  scoreCard: {
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
    gap: Spacing.one,
  },
  center: {
    textAlign: 'center',
  },
  actions: {
    gap: Spacing.two,
  },
  review: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  row: {
    gap: Spacing.half,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
});
