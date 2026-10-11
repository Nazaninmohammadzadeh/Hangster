'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { HostScreen } from '@/components/host-screen';
import { FinalResults, Leaderboard, PlayerQuestion } from '@/components/live-play';
import { GroupResultsView } from '@/components/live-vote';
import { getWsUrl } from '@/lib/config';
import { connectGameSocket, type SocketStatus } from '@/lib/game-socket';
import { gamesApi, roomTokens, type RoomState } from '@/lib/games';
import { useCountdown } from '@/lib/use-countdown';

const subscribeToNothing = () => () => {};

/** The player token of this tab (sessionStorage), read without a hydration mismatch. */
function useRoomToken(gameId: string): string | null | undefined {
  return useSyncExternalStore(
    subscribeToNothing,
    () => roomTokens.get(gameId),
    () => undefined, // server render: not known yet
  );
}

/**
 * A live room in the browser. A shared screen (the host doesn't play) gets the big host view;
 * players get the lobby, the questions, the reveal, the leaderboard and the final standings.
 * Everything shown is the latest state from the server (socket pushes and REST answers).
 */
export function RoomView({ gameId }: { gameId: string }) {
  const t = useTranslations('room');
  const token = useRoomToken(gameId);
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [ended, setEnded] = useState(false);

  // Keep the newest state: the highest seq wins (responses and pushes can cross).
  const accept = useCallback(
    (next: RoomState) =>
      setState((current) => (current && current.seq > next.seq ? current : next)),
    [],
  );

  useEffect(() => {
    if (!token) return;
    const connection = connectGameSocket({
      url: `${getWsUrl()}/ws/games/${gameId}/`,
      token,
      onState: accept,
      onStatus: setStatus,
      onFinalClose: () => {
        setEnded(true);
        // One last read shows why (finished, closed, left, gone).
        gamesApi
          .state(gameId, token)
          .then(accept)
          .catch(() => {});
      },
    });
    return () => connection.close();
  }, [gameId, token, accept]);

  if (token === undefined) {
    return <p className="text-muted">{t('connecting')}</p>;
  }
  if (token === null) {
    return <Message text={t('notInThisTab')} />;
  }
  if (!state) {
    return ended ? (
      <Message text={t('notInThisTab')} />
    ) : (
      <p className="text-muted" role="status">
        {t('connecting')}
      </p>
    );
  }
  if (state.me.left) return <Message text={t('youLeft')} />;
  if (state.state === 'abandoned') return <Message text={t('closedByHost')} />;
  if (state.state === 'cancelled') return <Message text={t('cancelled')} />;

  if (state.me.is_host && !state.me.plays) {
    return <HostScreen state={state} token={token} status={status} onState={accept} />;
  }
  return (
    <div className="mx-auto flex w-full max-w-md flex-col">
      <Room state={state} status={status} token={token} onState={accept} />
    </div>
  );
}

function Room({
  state,
  status,
  token,
  onState,
}: {
  state: RoomState;
  status: SocketStatus;
  token: string;
  onState: (state: RoomState) => void;
}) {
  const t = useTranslations('room');
  const tLive = useTranslations('live');
  const router = useRouter();
  const room = state.room;
  if (!room) return null;

  const done = () => {
    roomTokens.remove(state.id);
    router.push('/join');
  };

  if (state.state === 'finished') {
    return state.scored ? (
      <FinalResults state={state} onDone={done} />
    ) : (
      <GroupResultsView state={state} onDone={done} />
    );
  }

  async function leave() {
    if (!window.confirm(t('leaveConfirm'))) return;
    try {
      await gamesApi.leave(state.id, token);
    } catch {
      // Offline: the server notices when the socket goes away.
    }
    done();
  }

  const inPlay = state.state !== 'lobby' && state.state !== 'countdown';

  return (
    <div className="flex flex-col gap-6">
      {status === 'reconnecting' ? (
        <p role="status" className="border-warning rounded-xl border-2 px-4 py-3 text-sm font-bold">
          {t('reconnecting')}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <p className="text-muted flex-1 font-semibold">
          {inPlay
            ? tLive('questionOf', { number: state.question_number, count: state.question_count })
            : `${state.quiz.cover.emoji} ${state.quiz.title}`}
        </p>
        {inPlay && state.scored ? (
          <p className="font-extrabold">
            {tLive('score', { score: state.score.toLocaleString('en') })}
          </p>
        ) : null}
      </div>

      {state.state === 'leaderboard' ? (
        <Leaderboard state={state} token={token} onState={onState} />
      ) : inPlay && state.question ? (
        <PlayerQuestion key={state.question.number} state={state} token={token} onState={onState} />
      ) : (
        <Lobby state={state} />
      )}

      <button
        type="button"
        onClick={leave}
        className="border-border focus-visible:outline-primary min-h-12 self-center rounded-full border-2 px-6 font-bold focus-visible:outline-2">
        {t('leave')}
      </button>
    </div>
  );
}

function Lobby({ state }: { state: RoomState }) {
  const t = useTranslations('room');
  const room = state.room!;
  const host = room.host;

  return (
    <>
      {state.state === 'lobby' ? (
        <section className="bg-surface border-border flex flex-col items-center gap-1 rounded-3xl border p-6">
          <p className="text-muted text-sm font-bold">{t('code')}</p>
          <p
            className="text-5xl font-extrabold tracking-[0.2em] tabular-nums"
            aria-label={`${t('code')}: ${room.code.split('').join(' ')}`}
            data-testid="room-code">
            {room.code.slice(0, 3)} {room.code.slice(3)}
          </p>
        </section>
      ) : (
        <Countdown key={state.phase_ends_at} endsAt={state.phase_ends_at} />
      )}

      {host && !host.plays ? (
        <p className="text-muted text-center">{t('screenHost', { name: host.nickname })}</p>
      ) : null}
      {state.state === 'lobby' && host && !host.online ? (
        <p role="status" className="border-border rounded-xl border-2 px-4 py-3 text-sm">
          {t('hostOffline')}
        </p>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="players-heading">
        <h2 id="players-heading" className="text-xl font-bold">
          {t('players', { count: state.players.length, max: room.max_players })}
        </h2>
        <ul className="flex flex-col gap-2">
          {state.players.map((player) => {
            const badges = [
              player.is_host ? t('host') : null,
              player.id === state.me.id ? t('you') : null,
            ].filter(Boolean);
            return (
              <li
                key={player.id}
                className="border-border flex items-center gap-3 border-t pt-2"
                data-testid="room-player">
                <span
                  aria-hidden="true"
                  className="flex size-10 items-center justify-center rounded-full text-xl"
                  style={{ backgroundColor: player.avatar.color }}>
                  {player.avatar.emoji}
                </span>
                <span className="flex flex-1 flex-col">
                  <span className="font-bold">{player.nickname}</span>
                  {badges.length ? (
                    <span className="text-muted text-xs">{badges.join(' · ')}</span>
                  ) : null}
                </span>
                <span
                  className={`flex items-center gap-1.5 text-xs font-semibold ${player.online ? 'text-success' : 'text-muted'}`}>
                  <span
                    aria-hidden="true"
                    className={`size-2.5 rounded-full ${player.online ? 'bg-success' : 'bg-muted'}`}
                  />
                  {player.online ? t('online') : t('offline')}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {state.state === 'lobby' ? (
        <p className="text-muted text-center">{t('waitingForHost')}</p>
      ) : null}
    </>
  );
}

/** 3-2-1 towards the server's deadline, on the estimated server clock. */
function Countdown({ endsAt }: { endsAt: string | null }) {
  const t = useTranslations('room');
  const remaining = useCountdown(endsAt);
  if (remaining > 0) {
    return (
      <section className="flex flex-col items-center gap-1 py-6" aria-live="polite">
        <p className="text-muted text-sm font-bold">{t('startsIn')}</p>
        <p className="text-7xl font-extrabold tabular-nums">{Math.ceil(remaining / 1000)}</p>
      </section>
    );
  }
  // The first question arrives from the server in a moment.
  return (
    <section className="flex flex-col items-center py-6 text-center" aria-live="polite">
      <h2 className="text-3xl font-extrabold">{t('getReady')}</h2>
    </section>
  );
}

function Message({ text }: { text: string }) {
  const t = useTranslations('room');
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-start gap-4">
      <p role="status" className="text-xl font-bold">
        {text}
      </p>
      <Link
        href="/join"
        className="bg-primary text-on-primary focus-visible:outline-primary rounded-full px-6 py-3 font-bold focus-visible:outline-2">
        {t('joinAgain')}
      </Link>
    </div>
  );
}
