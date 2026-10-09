import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { LoadError } from '@/components/load-error';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, MinTouchTarget, Spacing } from '@/constants/theme';
import { useCountdown } from '@/hooks/use-countdown';
import { gameKeys, useGame, useGameAction, useStartSoloGame } from '@/hooks/use-game';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api/client';
import { describeError } from '@/lib/api/error-messages';
import { gamesApi, type GameCredential, type GameState } from '@/lib/api/games';
import { useAuthStore } from '@/lib/auth/auth-store';
import { loadActiveGame, useActiveGameStore } from '@/lib/games/active-game';

import { AnswerOptions } from './answer-options';
import { GameSummary } from './game-summary';
import { LiveRoom } from './live-room';
import { ResultBanner } from './result-banner';
import { TimerBar } from './timer-bar';

/** When the device's countdown ends, ask the server: it closes the question (after its grace). */
export const RECHECK_AFTER_DEADLINE_MS = 1_000;

/** "The game moved on" errors: the server's current state answers them. */
const STALE_CODES = new Set(['too_late', 'already_answered', 'not_current_question', 'game_over']);

const isStale = (error: unknown) => error instanceof ApiError && STALE_CODES.has(error.code);

/** The player token of this device's game, else the account (games from the history). */
function useGameCredential(id: string): { ready: boolean; credential: GameCredential | null } {
  const loaded = useActiveGameStore((state) => state.loaded);
  const active = useActiveGameStore((state) => state.game);
  const signedIn = useAuthStore((state) => state.status === 'signedIn');

  useEffect(() => {
    void loadActiveGame();
  }, []);

  if (active?.id === id) {
    return { ready: loaded, credential: { kind: 'player', token: active.token } };
  }
  return { ready: loaded, credential: signedIn ? { kind: 'account' } : null };
}

export function PlayScreen({ id }: { id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const { ready, credential } = useGameCredential(id);
  const game = useGame(id, ready ? credential : null);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  let content: ReactNode;
  if (game.data) {
    content = <GameView game={game.data} credential={credential} onLeave={leave} />;
  } else if (!ready || (credential && game.isPending)) {
    content = (
      <Centered>
        <ActivityIndicator color={theme.primary} />
      </Centered>
    );
  } else if (!credential || (game.error instanceof ApiError && game.error.status === 404)) {
    content = <Unavailable onLeave={leave} />;
  } else {
    content = (
      <Centered>
        <LoadError error={game.error} onRetry={() => void game.refetch()} />
      </Centered>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container}>{content}</SafeAreaView>
    </ThemedView>
  );
}

function GameView({
  game,
  credential,
  onLeave,
}: {
  game: GameState;
  credential: GameCredential | null;
  onLeave: () => void;
}) {
  if (game.kind === 'live') {
    return <LiveRoom game={game} credential={credential} onLeave={onLeave} />;
  }
  if (game.state === 'finished') {
    return <Finished game={game} onLeave={onLeave} />;
  }
  if (game.state === 'abandoned' || game.state === 'cancelled') {
    return <Ended reason={game.state} onLeave={onLeave} />;
  }
  if (!credential || !game.question) {
    return <Unavailable onLeave={onLeave} />;
  }
  // A new key per question resets the picked answer and the pending requests.
  return (
    <QuestionStage
      key={game.question.number}
      game={game}
      question={game.question}
      credential={credential}
      onLeave={onLeave}
    />
  );
}

function QuestionStage({
  game,
  question,
  credential,
  onLeave,
}: {
  game: GameState;
  question: NonNullable<GameState['question']>;
  credential: GameCredential;
  onLeave: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const isOpen = game.state === 'question_active';
  const remaining = useCountdown(isOpen ? question.ends_at : null);
  const [picked, setPicked] = useState<string | null>(game.result?.selected_option ?? null);

  const answer = useGameAction(game.id, (option: string) =>
    gamesApi.answer(game.id, credential, question.number, option),
  );
  const next = useGameAction(game.id, () => gamesApi.next(game.id, credential, question.number));
  const quit = useGameAction(game.id, () => gamesApi.quit(game.id, credential));

  const refresh = () => queryClient.invalidateQueries({ queryKey: gameKeys.detail(game.id) });
  const timeUp = isOpen && remaining <= 0 && !answer.isPending;
  const sendFailed = answer.isError && !isStale(answer.error);
  const locked = !isOpen || timeUp || answer.isPending || (picked !== null && !sendFailed);

  // The device's countdown is display only: once it ends, the server's state decides.
  useEffect(() => {
    if (!timeUp) {
      return;
    }
    const timer = setTimeout(
      () => void queryClient.invalidateQueries({ queryKey: gameKeys.detail(game.id) }),
      RECHECK_AFTER_DEADLINE_MS,
    );
    return () => clearTimeout(timer);
  }, [timeUp, game.id, game.server_time, queryClient]);

  const refreshIfStale = (error: unknown) => {
    if (isStale(error)) {
      void refresh();
    }
  };
  const pick = (optionId: string) => {
    setPicked(optionId);
    answer.mutate(optionId, { onError: refreshIfStale });
  };
  const goNext = () => next.mutate(undefined, { onError: refreshIfStale });

  const confirmQuit = () => {
    // Awaited, not a mutate() callback: the quit state unmounts this question first.
    const quitGame = async () => {
      try {
        await quit.mutateAsync(undefined);
      } catch {
        // Offline: the game stays on the server and can be continued later.
      }
      onLeave();
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`${t('play.quitTitle')}\n${t('play.quitMessage')}`)) {
        void quitGame();
      }
      return;
    }
    Alert.alert(t('play.quitTitle'), t('play.quitMessage'), [
      { text: t('play.keepPlaying'), style: 'cancel' },
      { text: t('play.quit'), style: 'destructive', onPress: () => void quitGame() },
    ]);
  };

  const isLast = question.number >= game.question_count;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('play.quit')}
          hitSlop={8}
          onPress={confirmQuit}
          style={styles.quit}>
          <ThemedText type="subtitle">✕</ThemedText>
        </Pressable>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.flex}>
          {t('play.questionOf', { number: question.number, count: game.question_count })}
        </ThemedText>
        <ThemedText type="defaultBold">
          {t('play.score', { score: new Intl.NumberFormat(i18n.language).format(game.score) })}
        </ThemedText>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {isOpen ? (
          <TimerBar remainingMs={remaining} timeLimitSeconds={question.time_limit_seconds} />
        ) : null}
        <ThemedText type="title" accessibilityRole="header">
          {question.text}
        </ThemedText>
        <AnswerOptions
          options={question.options}
          picked={picked}
          sending={answer.isPending}
          locked={locked}
          result={game.state === 'question_ended' ? game.result : null}
          onPick={pick}
        />
        {sendFailed && picked ? (
          <View style={styles.block}>
            <Notice tone="error" message={t('play.sendFailed')} />
            <Button label={t('common.retry')} variant="secondary" onPress={() => pick(picked)} />
          </View>
        ) : null}
        {game.state === 'question_ended' || timeUp ? (
          <ResultBanner
            options={question.options}
            result={game.state === 'question_ended' ? game.result : null}
          />
        ) : null}
        {game.state === 'question_ended' ? (
          <View style={styles.block}>
            {next.isError && !isStale(next.error) ? (
              <Notice tone="error" message={describeError(next.error, t)} />
            ) : null}
            <Button
              label={isLast ? t('play.seeResults') : t('play.next')}
              loading={next.isPending}
              onPress={goNext}
            />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Finished({ game, onLeave }: { game: GameState; onLeave: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status === 'signedIn');
  const start = useStartSoloGame();
  const summary = game.summary;

  if (!summary) {
    return <Unavailable onLeave={onLeave} />;
  }
  const playAgain = () =>
    start.mutate(
      { quizSlug: game.quiz.slug, signedIn },
      {
        onSuccess: ({ game: next }) =>
          router.replace({ pathname: '/play/[id]', params: { id: next.id } }),
      },
    );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <GameSummary
        game={{ ...game, summary }}
        onPlayAgain={playAgain}
        playAgainPending={start.isPending}
        playAgainError={start.isError ? describeError(start.error, t) : null}
        onDone={onLeave}
      />
    </ScrollView>
  );
}

/** The game is over without a result: the player quit, or the quiz was removed meanwhile. */
function Ended({ reason, onLeave }: { reason: 'abandoned' | 'cancelled'; onLeave: () => void }) {
  const { t } = useTranslation();

  return (
    <Centered>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.center}>
        {reason === 'cancelled' ? t('play.cancelled') : t('play.abandoned')}
      </ThemedText>
      <Button label={t('play.done')} onPress={onLeave} />
    </Centered>
  );
}

function Unavailable({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();

  return (
    <Centered>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.center}>
        {t('play.unavailable.title')}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.center}>
        {t('play.unavailable.description')}
      </ThemedText>
      <Button label={t('play.done')} onPress={onLeave} />
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  quit: {
    minWidth: MinTouchTarget,
    minHeight: MinTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.four,
    paddingTop: Spacing.two,
    gap: Spacing.four,
  },
  block: {
    gap: Spacing.two,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  center: {
    textAlign: 'center',
  },
});
