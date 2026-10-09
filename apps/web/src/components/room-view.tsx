'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { getWsUrl } from '@/lib/config';
import { connectGameSocket, type SocketStatus } from '@/lib/game-socket';
import { gamesApi, roomTokens, type RoomState } from '@/lib/games';

const subscribeToNothing = () => () => {};

/** The player token of this tab (sessionStorage), read without a hydration mismatch. */
function useRoomToken(gameId: string): string | null | undefined {
  return useSyncExternalStore(
    subscribeToNothing,
    () => roomTokens.get(gameId),
    () => undefined, // server render: not known yet
  );
}

/** A live room in the browser: lobby with presence, synchronized countdown, closing. */
export function RoomView({ gameId }: { gameId: string }) {
  const t = useTranslations('room');
  const token = useRoomToken(gameId);
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [ended, setEnded] = useState(false);
  // Server clock − device clock, from the latest state (good enough for a 3-2-1).
  const [clockOffset, setClockOffset] = useState(0);

  useEffect(() => {
    if (!token) return;
    const connection = connectGameSocket({
      url: `${getWsUrl()}/ws/games/${gameId}/`,
      token,
      // Keep the newest state: the highest seq wins.
      onState: (next) => {
        setClockOffset(Date.parse(next.server_time) - Date.now());
        setState((current) => (current && current.seq > next.seq ? current : next));
      },
      onStatus: setStatus,
      onFinalClose: () => {
        setEnded(true);
        // One last read shows why (closed, left, gone).
        gamesApi
          .state(gameId, token)
          .then((next) => setState(next))
          .catch(() => {});
      },
    });
    return () => connection.close();
  }, [gameId, token]);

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

  return <Room state={state} status={status} token={token} clockOffset={clockOffset} />;
}

function Room({
  state,
  status,
  token,
  clockOffset,
}: {
  state: RoomState;
  status: SocketStatus;
  token: string;
  clockOffset: number;
}) {
  const t = useTranslations('room');
  const router = useRouter();
  const room = state.room;
  if (!room) return null;

  async function leave() {
    if (!window.confirm(t('leaveConfirm'))) return;
    try {
      await gamesApi.leave(state.id, token);
    } catch {
      // Offline: the server notices when the socket goes away.
    }
    roomTokens.remove(state.id);
    router.push('/join');
  }

  return (
    <div className="flex flex-col gap-6">
      {status === 'reconnecting' ? (
        <p role="status" className="border-warning rounded-xl border-2 px-4 py-3 text-sm font-bold">
          {t('reconnecting')}
        </p>
      ) : null}

      <p className="text-muted font-semibold">
        {state.quiz.cover.emoji} {state.quiz.title}
      </p>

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
        <Countdown
          key={room.countdown_ends_at}
          endsAt={room.countdown_ends_at}
          clockOffset={clockOffset}
        />
      )}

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
        <p className="text-muted text-center">
          {t('waitingForHost')} {state.me.is_host ? t('hostStartsOnPhone') : null}
        </p>
      ) : null}

      <button
        type="button"
        onClick={leave}
        className="border-border focus-visible:outline-primary min-h-12 self-center rounded-full border-2 px-6 font-bold focus-visible:outline-2">
        {t('leave')}
      </button>
    </div>
  );
}

/** 3-2-1 towards the server's deadline, on the estimated server clock. */
function Countdown({ endsAt, clockOffset }: { endsAt: string | null; clockOffset: number }) {
  const t = useTranslations('room');
  const deadline = endsAt ? Date.parse(endsAt) : 0;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, deadline - (now + clockOffset));
  if (remaining > 0) {
    return (
      <section className="flex flex-col items-center gap-1 py-6" aria-live="polite">
        <p className="text-muted text-sm font-bold">{t('startsIn')}</p>
        <p className="text-7xl font-extrabold tabular-nums">{Math.ceil(remaining / 1000)}</p>
      </section>
    );
  }
  return (
    <section className="flex flex-col items-center gap-3 py-6 text-center" aria-live="polite">
      <h2 className="text-3xl font-extrabold">{t('started')}</h2>
      <p className="text-muted">{t('startedNote')}</p>
    </section>
  );
}

function Message({ text }: { text: string }) {
  const t = useTranslations('room');
  return (
    <div className="flex flex-col items-start gap-4">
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
