import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameCredential, GameState, Standing } from '@/lib/api/games';

import { MoveOn } from './live-question';

const MEDALS = ['🥇', '🥈', '🥉'];

/** Between two questions: the standings, then the room moves on (the host may skip ahead). */
export function Leaderboard({ game, credential }: { game: GameState; credential: GameCredential }) {
  const { t } = useTranslation();

  return (
    <View style={styles.block}>
      <View style={styles.heading}>
        <ThemedText type="title" accessibilityRole="header">
          {t('live.leaderboard')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          {t('live.afterQuestion', { number: game.question_number, count: game.question_count })}
        </ThemedText>
      </View>
      <StandingsList standings={game.standings ?? []} meId={game.me.id} showDelta />
      <MoveOn game={game} credential={credential} />
    </View>
  );
}

/** The end of a live game: the final standings and how this player did. */
export function FinalResults({ game, onDone }: { game: GameState; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const standings = game.standings ?? [];
  const mine = standings.find((row) => row.id === game.me.id);
  const format = (value: number) => new Intl.NumberFormat(i18n.language).format(value);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <QuizCoverArt cover={game.quiz.cover} size="md" />
      <View style={styles.heading}>
        <ThemedText type="title" accessibilityRole="header">
          {t('live.finalResults')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{game.quiz.title}</ThemedText>
      </View>
      {mine && game.summary ? (
        <View style={styles.heading} accessible>
          <ThemedText type="subtitle">
            {mine.rank === 1 ? t('live.youWon') : t('live.yourPlace', { rank: mine.rank })}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            {t('live.yourScore', {
              score: format(game.summary.score),
              correct: game.summary.correct_count,
              count: game.summary.question_count,
            })}
          </ThemedText>
        </View>
      ) : null}
      <StandingsList standings={standings} meId={game.me.id} />
      <Button label={t('play.done')} onPress={onDone} />
    </ScrollView>
  );
}

function StandingsList({
  standings,
  meId,
  showDelta = false,
}: {
  standings: Standing[];
  meId: string;
  showDelta?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const format = (value: number) => new Intl.NumberFormat(i18n.language).format(value);

  return (
    <View style={styles.list}>
      {standings.map((row) => {
        const isMe = row.id === meId;
        return (
          <View
            key={row.id}
            accessible
            accessibilityLabel={t('live.standing', {
              rank: row.rank,
              name: isMe ? `${row.nickname} (${t('live.you')})` : row.nickname,
              score: format(row.score),
            })}
            testID="standing"
            style={[
              styles.row,
              {
                borderColor: isMe ? theme.primary : theme.border,
                backgroundColor: isMe ? theme.backgroundSelected : theme.backgroundElement,
              },
            ]}>
            <ThemedText type="defaultBold" style={styles.rank}>
              {MEDALS[row.rank - 1] ?? `#${row.rank}`}
            </ThemedText>
            <Avatar avatar={row.avatar} size={36} />
            <View style={styles.flex}>
              <ThemedText type="defaultBold" numberOfLines={1}>
                {row.nickname}
              </ThemedText>
              {isMe ? (
                <ThemedText type="caption" themeColor="textSecondary">
                  {t('live.you')}
                </ThemedText>
              ) : null}
            </View>
            {showDelta && row.delta > 0 ? (
              <ThemedText type="smallBold" themeColor="success">
                {t('live.delta', { points: format(row.delta) })}
              </ThemedText>
            ) : null}
            <ThemedText type="defaultBold">
              {t('live.points', { score: format(row.score) })}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    alignItems: 'stretch',
    padding: Spacing.four,
    gap: Spacing.four,
  },
  block: {
    gap: Spacing.four,
  },
  heading: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 2,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  rank: {
    minWidth: 32,
    textAlign: 'center',
  },
  flex: {
    flex: 1,
  },
});
