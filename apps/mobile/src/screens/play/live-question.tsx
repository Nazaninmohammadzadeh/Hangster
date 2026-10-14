import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useCountdown } from '@/hooks/use-countdown';
import { gameKeys, useGameAction } from '@/hooks/use-game';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api/client';
import { describeError } from '@/lib/api/error-messages';
import {
  gamesApi,
  type GameCredential,
  type GameQuestion,
  type GameState,
  type Reveal,
} from '@/lib/api/games';

import { AnswerOptions } from './answer-options';
import { RECHECK_AFTER_DEADLINE_MS } from './constants';
import { ChoiceCards, VoteSplit } from './live-vote';
import { ResultBanner } from './result-banner';
import { TimerBar } from './timer-bar';

/** "The game moved on" errors: the server's current state answers them. */
const STALE_CODES = new Set(['too_late', 'already_answered', 'not_current_question', 'game_over']);
const isStale = (error: unknown) => error instanceof ApiError && STALE_CODES.has(error.code);
/** Characters after which a question is shown smaller. */
const LONG_QUESTION = 90;

type LiveQuestionProps = {
  game: GameState;
  question: GameQuestion;
  credential: GameCredential;
};

/**
 * A question in a live room: answer once before the server's deadline, see how many have
 * answered (never what), then the reveal — right answer, own points, how the room answered.
 * Opinion games (This or That) show big choice cards and, afterwards, how the room split and
 * who chose what. The room moves on by itself; the host may move on early.
 */
export function LiveQuestion({ game, question, credential }: LiveQuestionProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isOpen = game.state === 'question_active';
  const remaining = useCountdown(isOpen ? question.ends_at : null);
  const [picked, setPicked] = useState<string | null>(null);
  const answer = useGameAction(game.id, (option: string) =>
    gamesApi.answer(game.id, credential, question.number, option),
  );

  // After a reconnect the server remembers the choice even if this screen doesn't; once the
  // question is over only the answer the server counted is shown (a failed send never is).
  const choice = isOpen ? (picked ?? question.selected_option) : question.selected_option;
  const timeUp = isOpen && remaining <= 0 && !answer.isPending;
  const sendFailed = answer.isError && !isStale(answer.error);
  const locked =
    !game.me.plays || !isOpen || timeUp || answer.isPending || (choice !== null && !sendFailed);

  // The socket brings the end of the question; if it is down, ask once the deadline passed.
  useEffect(() => {
    if (!timeUp) {
      return;
    }
    const timer = setTimeout(
      () => void queryClient.invalidateQueries({ queryKey: gameKeys.detail(game.id) }),
      RECHECK_AFTER_DEADLINE_MS,
    );
    return () => clearTimeout(timer);
  }, [timeUp, game.id, queryClient]);

  const pick = (optionId: string) => {
    setPicked(optionId);
    answer.mutate(optionId, {
      onError: (error) => {
        if (isStale(error)) {
          void queryClient.invalidateQueries({ queryKey: gameKeys.detail(game.id) });
        }
      },
    });
  };

  const reveal = game.state === 'question_ended' ? game.reveal : null;
  // Mark the right answer for everyone once it is revealed.
  const marks = reveal
    ? (game.result ?? {
        outcome: 'timeout' as const,
        selected_option: null,
        correct_option: reveal.correct_option,
        points: 0,
        explanation: reveal.explanation,
      })
    : null;

  return (
    <View style={styles.container}>
      {isOpen ? (
        <TimerBar remainingMs={remaining} timeLimitSeconds={question.time_limit_seconds} />
      ) : null}
      {/* Dilemmas (Would You Rather) are long: a smaller size keeps the choices in view. */}
      <ThemedText
        type={question.text.length > LONG_QUESTION ? 'subtitle' : 'title'}
        accessibilityRole="header">
        {question.text}
      </ThemedText>
      {game.scored ? (
        <AnswerOptions
          options={question.options}
          picked={choice}
          sending={answer.isPending}
          locked={locked}
          result={marks}
          onPick={pick}
        />
      ) : reveal ? null : (
        <ChoiceCards options={question.options} picked={choice} locked={locked} onPick={pick} />
      )}

      {sendFailed && choice && isOpen ? (
        <View style={styles.block}>
          <Notice tone="error" message={t('play.sendFailed')} />
          <Button label={t('common.retry')} variant="secondary" onPress={() => pick(choice)} />
        </View>
      ) : null}

      {isOpen ? (
        <View style={styles.block} accessibilityLiveRegion="polite">
          {timeUp ? (
            <ThemedText themeColor="textSecondary" style={styles.center}>
              {t('live.waitingForResults')}
            </ThemedText>
          ) : choice !== null && !sendFailed && !answer.isPending ? (
            <ThemedText themeColor="textSecondary" style={styles.center}>
              {game.scored ? t('live.locked') : t('vote.voted')}
            </ThemedText>
          ) : null}
          <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
            {t(game.scored ? 'live.answered' : 'vote.votes', {
              count: question.answered_count,
              total: question.player_count,
            })}
          </ThemedText>
        </View>
      ) : null}

      {reveal && game.scored ? (
        <>
          {game.result ? <ResultBanner options={question.options} result={game.result} /> : null}
          <Distribution options={question.options} reveal={reveal} />
        </>
      ) : null}
      {reveal && !game.scored ? (
        <VoteSplit
          mode={game.mode}
          options={question.options}
          reveal={reveal}
          selected={game.me.plays ? question.selected_option : null}
        />
      ) : null}
      {reveal ? <MoveOn game={game} credential={credential} /> : null}
    </View>
  );
}

/** How the room answered, revealed after the question. */
function Distribution({ options, reveal }: { options: GameQuestion['options']; reveal: Reveal }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const counts = new Map(reveal.distribution.map((item) => [item.option_id, item.count]));
  const total = Math.max(1, ...reveal.distribution.map((item) => item.count));

  return (
    <View style={styles.block}>
      <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
        {t('live.distribution')}
      </ThemedText>
      {options.map((option) => {
        const count = counts.get(option.id) ?? 0;
        const correct = option.id === reveal.correct_option;
        return (
          <View
            key={option.id}
            accessible
            accessibilityLabel={`${option.text}: ${t('live.answerCount', { count })}`}
            style={styles.barRow}>
            <ThemedText type="small" numberOfLines={1} style={styles.barLabel}>
              {option.text}
            </ThemedText>
            <View style={[styles.barTrack, { backgroundColor: theme.backgroundElement }]}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${(count / total) * 100}%`,
                    backgroundColor: correct ? theme.success : theme.textSecondary,
                  },
                ]}
              />
            </View>
            <ThemedText type="smallBold" style={styles.barCount}>
              {count}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

/** When the room moves on by itself — and, for the host, a button to move on now. */
export function MoveOn({ game, credential }: { game: GameState; credential: GameCredential }) {
  const { t } = useTranslation();
  const remaining = useCountdown(game.phase_ends_at);
  const phase = game.state === 'leaderboard' ? 'leaderboard' : 'question_ended';
  const last = game.question_number >= game.question_count;
  const skip = useGameAction(game.id, () =>
    gamesApi.skip(game.id, credential, game.question_number, phase),
  );
  const seconds = Math.ceil(remaining / 1000);
  // Without scores there is no leaderboard: the reveal leads to the next question.
  const [waitKey, buttonKey] =
    phase === 'leaderboard' || (!last && !game.scored)
      ? ['live.nextQuestionIn', 'live.nextQuestion']
      : last
        ? ['live.finalResultsIn', 'live.seeFinalResults']
        : ['live.leaderboardIn', 'live.showLeaderboard'];

  return (
    <View style={styles.block}>
      {seconds > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          {t(waitKey, { seconds })}
        </ThemedText>
      ) : null}
      {game.me.is_host ? (
        <>
          {skip.isError ? <Notice tone="error" message={describeError(skip.error, t)} /> : null}
          <Button
            label={t(buttonKey)}
            variant="secondary"
            loading={skip.isPending}
            onPress={() => skip.mutate(undefined)}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.four,
  },
  block: {
    gap: Spacing.two,
  },
  center: {
    textAlign: 'center',
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  barLabel: {
    width: '35%',
  },
  barTrack: {
    flex: 1,
    height: 12,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  barCount: {
    minWidth: 24,
    textAlign: 'right',
  },
});
