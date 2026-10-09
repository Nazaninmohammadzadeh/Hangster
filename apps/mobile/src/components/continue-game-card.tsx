import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useGame } from '@/hooks/use-game';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api/client';
import { OVER_STATES } from '@/lib/api/games';
import {
  clearActiveGame,
  loadActiveGame,
  useActiveGameStore,
  type ActiveGame,
} from '@/lib/games/active-game';

/** "Continue playing" for a game this device started and hasn't finished (e.g. after a restart). */
export function ContinueGameCard() {
  const game = useActiveGameStore((state) => state.game);

  useEffect(() => {
    void loadActiveGame();
  }, []);

  return game ? <ContinueGame game={game} /> : null;
}

function ContinueGame({ game }: { game: ActiveGame }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const state = useGame(game.id, { kind: 'player', token: game.token });
  const gone = state.error instanceof ApiError && state.error.status === 404;

  useEffect(() => {
    if (gone) {
      void clearActiveGame(game.id); // e.g. the database was reset
    }
  }, [gone, game.id]);

  const data = state.data;
  if (!data || OVER_STATES.includes(data.state) || data.me.left) {
    return null;
  }
  const inRoom = data.kind === 'live' && data.room !== null;
  const title = inRoom ? t('room.backToRoom') : t('play.continue');
  const progress = inRoom
    ? t('room.roomCode', { code: data.room?.code })
    : t('play.questionOf', { number: data.question_number, count: data.question_count });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${data.quiz.title}, ${progress}`}
      onPress={() => router.push({ pathname: '/play/[id]', params: { id: game.id } })}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.backgroundElement, borderColor: theme.primary },
        pressed && styles.pressed,
      ]}>
      <QuizCoverArt cover={data.quiz.cover} size="sm" />
      <View style={styles.text}>
        <ThemedText type="smallBold" themeColor="primary">
          {title}
        </ThemedText>
        <ThemedText type="defaultBold" numberOfLines={1}>
          {data.quiz.title}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {progress}
        </ThemedText>
      </View>
      <ThemedText type="subtitle" themeColor="primary" importantForAccessibility="no">
        ▶
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.two,
  },
  text: {
    flex: 1,
    gap: Spacing.half,
  },
  pressed: {
    opacity: 0.85,
  },
});
