'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';

import {
  Distribution,
  LETTERS,
  LONG_QUESTION,
  MoveOn,
  Standings,
  TimerBar,
} from '@/components/live-play';
import { ChoiceBoard, GroupResultsView, VoteSplit } from '@/components/live-vote';
import type { SocketStatus } from '@/lib/game-socket';
import { gamesApi, roomTokens, type RoomState, type SkippablePhase } from '@/lib/games';
import { useCountdown } from '@/lib/use-countdown';

const subscribeToNothing = () => () => {};

/** Where phones join: this site's /join (known only in the browser). */
function useJoinUrl(): string {
  return useSyncExternalStore(
    subscribeToNothing,
    () => `${window.location.host}/join`,
    () => '',
  );
}

type Props = {
  state: RoomState;
  token: string;
  status: SocketStatus;
  onState: (state: RoomState) => void;
};

/**
 * The shared screen of a room (laptop, TV): big code, players, the question everyone answers
 * on their phone, the reveal and the leaderboard. Shows no private answers before the end.
 * Keyboard: Space starts, Enter moves on, Esc closes the room — buttons do the same.
 */
export function HostScreen({ state, token, status, onState }: Props) {
  const t = useTranslations('screen');
  const tRoom = useTranslations('room');
  const tLive = useTranslations('live');
  const router = useRouter();
  const room = state.room!;
  const joinUrl = useJoinUrl();
  const [error, setError] = useState<string | null>(null);
  const enough = state.players.length >= room.min_players;

  async function start() {
    setError(null);
    try {
      onState(await gamesApi.start(state.id, token));
    } catch {
      setError(t('needPlayers', { count: room.min_players }));
    }
  }

  async function next() {
    const phase = state.state as SkippablePhase;
    try {
      onState(await gamesApi.skip(state.id, token, state.question_number, phase));
    } catch {
      // The room moves on by itself anyway.
    }
  }

  async function close() {
    if (!window.confirm(t('closeConfirm'))) return;
    try {
      await gamesApi.leave(state.id, token);
    } catch {
      // Offline: the server ends nothing until the host is back; leave anyway.
    }
    roomTokens.remove(state.id);
    router.push('/host');
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, button, a')) return; // their own keys
    if (event.key === ' ' && state.state === 'lobby' && enough) {
      event.preventDefault();
      void start();
    } else if (
      event.key === 'Enter' &&
      (state.state === 'question_ended' || state.state === 'leaderboard')
    ) {
      event.preventDefault();
      void next();
    } else if (event.key === 'Escape') {
      void close();
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (state.state === 'finished') {
    return (
      <div className="flex flex-col gap-8">
        <Title state={state} />
        {state.scored ? (
          <>
            <h2 className="text-center text-5xl font-extrabold">{tLive('finalResults')}</h2>
            <div className="mx-auto w-full max-w-3xl">
              <Standings standings={state.standings ?? []} large />
            </div>
          </>
        ) : (
          <GroupResultsView state={state} large />
        )}
        <Link
          href="/host"
          className="bg-primary text-on-primary self-center rounded-full px-8 py-4 text-xl font-bold">
          {t('hostAnother')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-4">
        <Title state={state} />
        <span className="flex-1" />
        {state.state !== 'lobby' ? (
          <span className="bg-surface rounded-full px-4 py-2 text-xl font-extrabold tracking-widest tabular-nums">
            {room.code}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void close()}
          className="border-border focus-visible:outline-primary min-h-12 rounded-full border-2 px-5 font-bold focus-visible:outline-2">
          {t('closeRoom')}
        </button>
      </div>

      {status === 'reconnecting' ? (
        <p role="status" className="border-warning rounded-xl border-2 px-4 py-3 font-bold">
          {tRoom('reconnecting')}
        </p>
      ) : null}

      {state.state === 'lobby' ? (
        <Lobby state={state} joinUrl={joinUrl} enough={enough} error={error} onStart={start} />
      ) : state.state === 'countdown' ? (
        <BigCountdown endsAt={state.phase_ends_at} />
      ) : state.state === 'leaderboard' ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <h2 className="text-center text-5xl font-extrabold">{tLive('leaderboard')}</h2>
          <Standings standings={state.standings ?? []} showDelta large />
          <MoveOn state={state} token={token} onState={onState} large />
        </div>
      ) : state.question ? (
        <Question state={state} token={token} onState={onState} />
      ) : null}

      <p className="text-muted text-center text-sm">{t('shortcuts')}</p>
    </div>
  );
}

function Title({ state }: { state: RoomState }) {
  return (
    <p className="text-muted text-xl font-bold">
      <span aria-hidden="true">{state.quiz.cover.emoji}</span> {state.quiz.title}
    </p>
  );
}

function Lobby({
  state,
  joinUrl,
  enough,
  error,
  onStart,
}: {
  state: RoomState;
  joinUrl: string;
  enough: boolean;
  error: string | null;
  onStart: () => Promise<void>;
}) {
  const t = useTranslations('screen');
  const tRoom = useTranslations('room');
  const room = state.room!;
  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <section className="bg-surface border-border flex flex-col items-center justify-center gap-3 rounded-3xl border p-10 text-center">
        <p className="text-2xl font-bold">{t('joinAt', { url: joinUrl })}</p>
        <p className="text-muted">{t('orApp')}</p>
        <p className="text-muted mt-4 font-bold">{t('code')}</p>
        <p
          className="text-6xl font-extrabold tracking-[0.15em] whitespace-nowrap tabular-nums sm:text-7xl xl:text-8xl"
          aria-label={`${t('code')}: ${room.code.split('').join(' ')}`}
          data-testid="room-code">
          {room.code.slice(0, 3)} {room.code.slice(3)}
        </p>
      </section>
      <section className="flex flex-col gap-4" aria-labelledby="screen-players">
        <h2 id="screen-players" className="text-3xl font-extrabold">
          {t('players', { count: state.players.length, max: room.max_players })}
        </h2>
        {state.players.length ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {state.players.map((player) => (
              <li
                key={player.id}
                data-testid="room-player"
                className={`bg-surface flex items-center gap-3 rounded-2xl p-3 ${player.online ? '' : 'opacity-60'}`}>
                <span
                  aria-hidden="true"
                  className="flex size-12 items-center justify-center rounded-full text-2xl"
                  style={{ backgroundColor: player.avatar.color }}>
                  {player.avatar.emoji}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-lg font-bold">{player.nickname}</span>
                  <span
                    className={`text-xs font-semibold ${player.online ? 'text-success' : 'text-muted'}`}>
                    {player.online ? tRoom('online') : tRoom('offline')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted text-xl">{t('noPlayersYet')}</p>
        )}
        {error ? (
          <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 font-bold">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={!enough}
          onClick={() => void onStart()}
          className="bg-primary text-on-primary focus-visible:outline-primary min-h-16 rounded-full px-8 text-2xl font-bold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">
          {t('start')}
        </button>
        {!enough ? (
          <p className="text-muted text-center">{t('needPlayers', { count: room.min_players })}</p>
        ) : null}
      </section>
    </div>
  );
}

function BigCountdown({ endsAt }: { endsAt: string | null }) {
  const tRoom = useTranslations('room');
  const remaining = useCountdown(endsAt);
  return (
    <section className="flex flex-col items-center gap-2 py-16" aria-live="polite">
      {remaining > 0 ? (
        <>
          <p className="text-muted text-2xl font-bold">{tRoom('startsIn')}</p>
          <p className="text-[10rem] leading-none font-extrabold tabular-nums">
            {Math.ceil(remaining / 1000)}
          </p>
        </>
      ) : (
        <p className="text-5xl font-extrabold">{tRoom('getReady')}</p>
      )}
    </section>
  );
}

/** The question for everyone to read; answers stay private until the reveal. */
function Question({ state, token, onState }: Omit<Props, 'status'>) {
  const t = useTranslations('screen');
  const tLive = useTranslations('live');
  const tVote = useTranslations('vote');
  const question = state.question!;
  const isOpen = state.state === 'question_active';
  const remaining = useCountdown(isOpen ? question.ends_at : null);
  const reveal = state.state === 'question_ended' ? state.reveal : null;

  return (
    <div className="flex flex-col gap-8">
      <p className="text-muted text-center text-xl font-bold">
        {tLive('questionOf', { number: question.number, count: state.question_count })}
      </p>
      <h2
        className={`text-center leading-tight font-extrabold text-balance ${question.text.length > LONG_QUESTION ? 'text-4xl' : 'text-5xl'}`}>
        {question.text}
      </h2>
      {isOpen ? (
        <div className="mx-auto w-full max-w-4xl">
          <TimerBar remaining={remaining} limit={question.time_limit_seconds} />
        </div>
      ) : null}
      {reveal ? (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          {state.scored ? (
            <Distribution question={question} reveal={reveal} large />
          ) : (
            <VoteSplit mode={state.mode} options={question.options} reveal={reveal} large />
          )}
          {reveal.explanation ? (
            <p className="text-muted text-center text-xl">{reveal.explanation}</p>
          ) : null}
          <MoveOn state={state} token={token} onState={onState} large />
        </div>
      ) : !state.scored ? (
        <>
          <ChoiceBoard options={question.options} />
          <p className="text-center text-3xl font-extrabold" aria-live="polite">
            {tVote('votes', { count: question.answered_count, total: question.player_count })}
          </p>
        </>
      ) : (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {question.options.map((option, index) => (
              <li
                key={option.id}
                className="bg-surface border-border flex min-h-24 items-center gap-4 rounded-3xl border-2 px-6 text-3xl font-bold">
                <span
                  aria-hidden="true"
                  className="bg-surface-strong flex size-14 shrink-0 items-center justify-center rounded-full">
                  {LETTERS[index]}
                </span>
                {option.text}
              </li>
            ))}
          </ul>
          <p className="text-center text-3xl font-extrabold" aria-live="polite">
            {t('answered', { count: question.answered_count, total: question.player_count })}
          </p>
        </>
      )}
    </div>
  );
}
