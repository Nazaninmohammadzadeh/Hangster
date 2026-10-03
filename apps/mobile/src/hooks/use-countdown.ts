import { useEffect, useState } from 'react';

import { serverClock } from '@/lib/games/server-clock';

const TICK_MS = 100;

/**
 * Milliseconds left until `endsAt` on the estimated server clock, updated ten
 * times a second. Display only: the server decides when a question is over.
 * Mount it per question (the play screen keys questions) so it starts fresh.
 */
export function useCountdown(endsAt: string | null | undefined): number {
  const deadline = endsAt ? Date.parse(endsAt) : Number.NaN;
  const [now, setNow] = useState(() => serverClock.now());

  useEffect(() => {
    if (Number.isNaN(deadline)) {
      return;
    }
    const timer = setInterval(() => setNow(serverClock.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [deadline]);

  return Number.isNaN(deadline) ? 0 : Math.max(0, deadline - now);
}
