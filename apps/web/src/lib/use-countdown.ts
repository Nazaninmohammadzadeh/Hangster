'use client';

import { useEffect, useState } from 'react';

import { serverClock } from '@/lib/server-clock';

/**
 * Milliseconds left until `endsAt` on the estimated server clock, ten times a second.
 * Display only: the server decides when a phase is over.
 */
export function useCountdown(endsAt: string | null | undefined): number {
  const deadline = endsAt ? Date.parse(endsAt) : Number.NaN;
  const [now, setNow] = useState(() => serverClock.now());

  useEffect(() => {
    if (Number.isNaN(deadline)) return;
    const timer = window.setInterval(() => setNow(serverClock.now()), 100);
    return () => window.clearInterval(timer);
  }, [deadline]);

  return Number.isNaN(deadline) ? 0 : Math.max(0, deadline - now);
}
