'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { ChoiceCards, VoteSplit } from '@/components/live-vote';

import {
  gamesApi,
  type ApiError,
  type GameQuestion,
  type Reveal,
  type RoomState,
  type SkippablePhase,
  type Standing,
} from '@/lib/games';
import { useCountdown } from '@/lib/use-countdown';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** Characters after which a question is shown smaller (dilemmas are long). */
export const LONG_QUESTION = 90;
const MEDALS = ['🥇', '🥈', '🥉'];
/** "The game moved on" errors: the server's current state answers them. */
const STALE_CODES = new Set(['too_late', 'already_answered', 'not_current_question', 'game_over']);
/** When the countdown ends, ask the server (it closes the question after its grace). */
const RECHECK_AFTER_DEADLINE_MS = 1_000;

type Props = { state: RoomState; token: string; onState: (state: RoomState) => void };

/** A question for a player in the browser: answer once, then the reveal. */
export function PlayerQuestion({ state, token, onState }: Props) {
  const t = useTranslations('live');
  const tVote = useTranslations('vote');
  const question = state.question!;
  const isOpen = state.state === 'question_active';
  const remaining = useCountdown(isOpen ? question.ends_at : null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  // Once the question is over only the answer the server counted is shown.
  const choice = isOpen ? (picked ?? question.selected_option) : question.selected_option;
  const timeUp = isOpen && remaining <= 0 && !sending;
  const locked = !isOpen || timeUp || sending || (choice !== null && !failed);

  // The socket brings the end of the question; if it is down, ask once the deadline passed.
  useEffect(() => {
    if (!timeUp) return;
    const timer = window.setTimeout(() => {
      gamesApi
        .state(state.id, token)
        .then(onState)
        .catch(() => {});
    }, RECHECK_AFTER_DEADLINE_MS);
    return () => window.clearTimeout(timer);
  }, [timeUp, state.id, token, onState]);

  async function pick(optionId: string) {
    setPicked(optionId);
    setSending(true);
    setFailed(false);
    try {
      onState(await gamesApi.answer(state.id, token, question.number, optionId));
    } catch (error) {
      if (STALE_CODES.has((error as ApiError).code)) {
        gamesApi
          .state(state.id, token)
          .then(onState)
          .catch(() => {});
      } else {
        setFailed(true);
      }
    } finally {
      setSending(false);
    }
  }

  const reveal = state.state === 'question_ended' ? state.reveal : null;
  const result = reveal ? state.result : null;

  return (
    <div className="flex flex-col gap-5">
      {isOpen ? <TimerBar remaining={remaining} limit={question.time_limit_seconds} /> : null}
      <h2
        className={`font-extrabold text-balance ${question.text.length > LONG_QUESTION ? 'text-xl' : 'text-2xl'}`}>
        {question.text}
      </h2>
      {!state.scored && !reveal ? (
        <ChoiceCards
          options={question.options}
          picked={choice}
          locked={locked}
          onPick={(optionId) => void pick(optionId)}
        />
      ) : null}
      <ul className={`flex flex-col gap-2 ${state.scored ? '' : 'hidden'}`}>
        {question.options.map((option, index) => {
          const letter = LETTERS[index] ?? String(index + 1);
          const isPicked = option.id === choice;
          const isCorrect = reveal?.correct_option === option.id;
          const isWrongPick = reveal !== null && isPicked && !isCorrect;
          const tone = isCorrect
            ? 'border-success'
            : isWrongPick
              ? 'border-danger'
              : isPicked
                ? 'border-primary bg-surface-strong'
                : 'border-border';
          const extra = isCorrect ? t('correctOption') : isPicked ? t('yourOption') : null;
          return (
            <li key={option.id}>
              <button
                type="button"
                disabled={locked}
                aria-pressed={isPicked}
                aria-label={`${letter}: ${option.text}${extra ? `, ${extra}` : ''}`}
                onClick={() => void pick(option.id)}
                className={`focus-visible:outline-primary flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 px-4 text-left font-bold focus-visible:outline-2 ${tone} ${reveal && !isCorrect && !isPicked ? 'opacity-55' : ''}`}>
                <span
                  aria-hidden="true"
                  className="bg-surface-strong flex size-8 shrink-0 items-center justify-center rounded-full text-sm">
                  {letter}
                </span>
                <span className="flex-1">{option.text}</span>
                {isCorrect ? (
                  <span aria-hidden="true" className="text-success">
                    ✓
                  </span>
                ) : isWrongPick ? (
                  <span aria-hidden="true" className="text-danger">
                    ✕
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {failed && choice && isOpen ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 text-sm font-bold">
            ✕ {t('sendFailed')}
          </p>
          <button
            type="button"
            onClick={() => void pick(choice)}
            className="border-border min-h-12 rounded-full border-2 px-6 font-bold">
            {t('retry')}
          </button>
        </div>
      ) : null}

      {isOpen ? (
        <div className="text-muted flex flex-col items-center gap-1 text-center" aria-live="polite">
          {timeUp ? (
            <p>{t('waitingForResults')}</p>
          ) : choice !== null && !failed && !sending ? (
            <p>{state.scored ? t('locked') : tVote('voted')}</p>
          ) : null}
          <p className="text-sm font-bold">
            {state.scored
              ? t('answered', { count: question.answered_count, total: question.player_count })
              : tVote('votes', { count: question.answered_count, total: question.player_count })}
          </p>
        </div>
      ) : null}

      {reveal && state.scored ? (
        <>
          {result ? <ResultBanner question={question} result={result} /> : null}
          <Distribution question={question} reveal={reveal} />
        </>
      ) : null}
      {reveal && !state.scored ? (
        <VoteSplit
          mode={state.mode}
          options={question.options}
          reveal={reveal}
          selected={question.selected_option}
        />
      ) : null}
      {reveal ? <MoveOn state={state} token={token} onState={onState} /> : null}
    </div>
  );
}

export function TimerBar({ remaining, limit }: { remaining: number; limit: number }) {
  const t = useTranslations('live');
  const fraction = Math.min(1, remaining / (limit * 1000));
  const seconds = Math.ceil(remaining / 1000);
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-label={t('secondsLeft', { count: seconds })}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={seconds}
        className="bg-surface-strong h-3 overflow-hidden rounded-full">
        <div
          className={`h-full rounded-full ${seconds <= 5 ? 'bg-danger' : 'bg-primary'}`}
          style={{ width: `${fraction * 100}%` }}
        />
      </div>
      <p className="text-muted text-right text-sm font-bold tabular-nums">{seconds}</p>
    </div>
  );
}

function ResultBanner({
  question,
  result,
}: {
  question: GameQuestion;
  result: NonNullable<RoomState['result']>;
}) {
  const t = useTranslations('live');
  const answer = question.options.find((option) => option.id === result.correct_option)?.text;
  const look = {
    correct: { symbol: '✅', title: t('correct'), border: 'border-success' },
    wrong: { symbol: '❌', title: t('wrong'), border: 'border-danger' },
    timeout: { symbol: '⏰', title: t('timeUp'), border: 'border-warning' },
    voted: { symbol: '🗳️', title: t('voted'), border: 'border-primary' },
  }[result.outcome];
  return (
    <div role="status" className={`flex flex-col gap-1 rounded-2xl border-2 p-4 ${look.border}`}>
      <p className="flex items-center gap-2 text-xl font-extrabold">
        <span aria-hidden="true">{look.symbol}</span>
        <span className="flex-1">{look.title}</span>
        {result.outcome === 'correct' ? (
          <span className="text-success text-base">
            {t('pointsEarned', { points: result.points.toLocaleString('en') })}
          </span>
        ) : null}
      </p>
      {result.outcome !== 'correct' && answer ? (
        <p className="text-sm">{t('answerWas', { answer })}</p>
      ) : null}
      {result.explanation ? <p className="text-muted text-sm">{result.explanation}</p> : null}
    </div>
  );
}

/** How the room answered (revealed after the question). */
export function Distribution({
  question,
  reveal,
  large = false,
}: {
  question: GameQuestion;
  reveal: Reveal;
  large?: boolean;
}) {
  const t = useTranslations('live');
  const counts = new Map(reveal.distribution.map((item) => [item.option_id, item.count]));
  const most = Math.max(1, ...reveal.distribution.map((item) => item.count));
  return (
    <section className="flex flex-col gap-2" aria-labelledby={`distribution-${question.number}`}>
      <h3
        id={`distribution-${question.number}`}
        className={`text-muted font-bold ${large ? 'text-xl' : 'text-sm'}`}>
        {t('distribution')}
      </h3>
      <ul className="flex flex-col gap-2">
        {question.options.map((option, index) => {
          const count = counts.get(option.id) ?? 0;
          const correct = option.id === reveal.correct_option;
          return (
            <li
              key={option.id}
              aria-label={`${option.text}: ${t('answerCount', { count })}`}
              className={`flex items-center gap-3 ${large ? 'text-2xl' : 'text-sm'}`}>
              <span className="w-2/5 truncate font-bold">
                {LETTERS[index]} · {option.text}
              </span>
              <span className="bg-surface-strong h-3 flex-1 overflow-hidden rounded-full">
                <span
                  className={`block h-full rounded-full ${correct ? 'bg-success' : 'bg-muted'}`}
                  style={{ width: `${(count / most) * 100}%` }}
                />
              </span>
              <span className="w-8 text-right font-extrabold tabular-nums">{count}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** When the room moves on by itself — and, for the host, a button to move on now. */
export function MoveOn({ state, token, onState, large = false }: Props & { large?: boolean }) {
  const t = useTranslations('live');
  const remaining = useCountdown(state.phase_ends_at);
  const phase: SkippablePhase = state.state === 'leaderboard' ? 'leaderboard' : 'question_ended';
  const last = state.question_number >= state.question_count;
  const seconds = Math.ceil(remaining / 1000);
  // Without scores there is no leaderboard: the reveal leads to the next question.
  const [waitKey, buttonKey] =
    phase === 'leaderboard' || (!last && !state.scored)
      ? (['nextQuestionIn', 'nextQuestion'] as const)
      : last
        ? (['finalResultsIn', 'seeFinalResults'] as const)
        : (['leaderboardIn', 'showLeaderboard'] as const);

  async function skip() {
    try {
      onState(await gamesApi.skip(state.id, token, state.question_number, phase));
    } catch {
      // The room moves on by itself anyway.
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {seconds > 0 ? (
        <p className={`text-muted ${large ? 'text-xl' : 'text-sm'}`}>{t(waitKey, { seconds })}</p>
      ) : null}
      {state.me.is_host ? (
        <button
          type="button"
          onClick={() => void skip()}
          className={`bg-primary text-on-primary focus-visible:outline-primary rounded-full px-8 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 ${large ? 'min-h-16 text-2xl' : 'min-h-12'}`}>
          {t(buttonKey)}
        </button>
      ) : null}
    </div>
  );
}

export function Standings({
  standings,
  meId,
  showDelta = false,
  large = false,
}: {
  standings: Standing[];
  meId?: string;
  showDelta?: boolean;
  large?: boolean;
}) {
  const t = useTranslations('live');
  return (
    <ol className="flex flex-col gap-2">
      {standings.map((row) => {
        const isMe = row.id === meId;
        return (
          <li
            key={row.id}
            data-testid="standing"
            className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-2 ${isMe ? 'border-primary bg-surface-strong' : 'border-border bg-surface'} ${large ? 'text-3xl' : ''}`}>
            <span className="w-10 text-center font-extrabold">
              {MEDALS[row.rank - 1] ?? `#${row.rank}`}
            </span>
            <span
              aria-hidden="true"
              className={`flex items-center justify-center rounded-full ${large ? 'size-14 text-3xl' : 'size-9 text-lg'}`}
              style={{ backgroundColor: row.avatar.color }}>
              {row.avatar.emoji}
            </span>
            <span className="flex-1 truncate font-bold">
              {row.nickname}
              {isMe ? <span className="text-muted text-xs"> · {t('you')}</span> : null}
            </span>
            {showDelta && row.delta > 0 ? (
              <span className="text-success font-bold">+{row.delta.toLocaleString('en')}</span>
            ) : null}
            <span className="font-extrabold tabular-nums">
              {t('points', { score: row.score.toLocaleString('en') })}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function Leaderboard({ state, token, onState }: Props) {
  const t = useTranslations('live');
  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <h2 className="text-3xl font-extrabold">{t('leaderboard')}</h2>
        <p className="text-muted">
          {t('afterQuestion', { number: state.question_number, count: state.question_count })}
        </p>
      </div>
      <Standings standings={state.standings ?? []} meId={state.me.id} showDelta />
      <MoveOn state={state} token={token} onState={onState} />
    </div>
  );
}

/** The end of the game for a player: the final standings and how they did. */
export function FinalResults({ state, onDone }: { state: RoomState; onDone: () => void }) {
  const t = useTranslations('live');
  const standings = state.standings ?? [];
  const mine = standings.find((row) => row.id === state.me.id);
  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <p className="text-4xl" aria-hidden="true">
          {state.quiz.cover.emoji}
        </p>
        <h2 className="text-3xl font-extrabold">{t('finalResults')}</h2>
        <p className="text-muted">{state.quiz.title}</p>
      </div>
      {mine && state.summary ? (
        <div className="text-center">
          <p className="text-2xl font-extrabold">
            {mine.rank === 1 ? t('youWon') : t('yourPlace', { rank: mine.rank })}
          </p>
          <p className="text-muted">
            {t('yourScore', {
              score: state.summary.score.toLocaleString('en'),
              correct: state.summary.correct_count,
              count: state.summary.question_count,
            })}
          </p>
        </div>
      ) : null}
      <Standings standings={standings} meId={state.me.id} />
      <button
        type="button"
        onClick={onDone}
        className="bg-primary text-on-primary focus-visible:outline-primary min-h-12 self-center rounded-full px-8 font-bold focus-visible:outline-2">
        {t('done')}
      </button>
    </div>
  );
}
