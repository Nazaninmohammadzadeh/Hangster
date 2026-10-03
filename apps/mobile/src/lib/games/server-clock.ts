/**
 * Estimates the server clock from `server_time` in API responses, so countdowns
 * follow the server (the only authority for game timing), not the device clock.
 *
 * offset = server_time − (moment the request was half-way), using the response
 * with the shortest round trip among the last few: it has the smallest error.
 */

const MAX_SAMPLES = 5;

type Sample = { offsetMs: number; rttMs: number };

export type ServerClock = {
  observe: (serverTimeIso: string, sentAtMs: number, receivedAtMs: number) => void;
  /** Current server time in epoch milliseconds (device time until the first sample). */
  now: () => number;
  offsetMs: () => number | null;
};

export function createServerClock(deviceNow: () => number = Date.now): ServerClock {
  let samples: Sample[] = [];

  const best = (): Sample | null =>
    samples.reduce<Sample | null>(
      (winner, sample) => (!winner || sample.rttMs < winner.rttMs ? sample : winner),
      null,
    );

  return {
    observe(serverTimeIso, sentAtMs, receivedAtMs) {
      const serverMs = Date.parse(serverTimeIso);
      if (Number.isNaN(serverMs) || receivedAtMs < sentAtMs) {
        return;
      }
      const rttMs = receivedAtMs - sentAtMs;
      samples = [...samples, { offsetMs: serverMs - (sentAtMs + rttMs / 2), rttMs }].slice(
        -MAX_SAMPLES,
      );
    },
    now: () => deviceNow() + (best()?.offsetMs ?? 0),
    offsetMs: () => best()?.offsetMs ?? null,
  };
}

/** The app-wide estimate, fed by every game API response. */
export const serverClock = createServerClock();
