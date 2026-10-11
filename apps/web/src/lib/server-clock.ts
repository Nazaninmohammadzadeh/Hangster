/**
 * The server clock as seen from this browser. Game timing belongs to the server: countdowns
 * use `ends_at − serverClock.now()`, never the device clock alone.
 *
 * offset = server_time − (moment the request was half-way), from the reply with the
 * shortest round trip among the last few (REST responses and socket pongs): it has the
 * smallest error. Until the first sample, the device clock is used.
 */

const MAX_SAMPLES = 5;

type Sample = { offsetMs: number; rttMs: number };

export function createServerClock(deviceNow: () => number = Date.now) {
  let samples: Sample[] = [];

  const best = (): Sample | null =>
    samples.reduce<Sample | null>(
      (winner, sample) => (!winner || sample.rttMs < winner.rttMs ? sample : winner),
      null,
    );

  return {
    observe(serverTimeIso: string, sentAtMs: number, receivedAtMs: number): void {
      const serverMs = Date.parse(serverTimeIso);
      if (Number.isNaN(serverMs) || receivedAtMs < sentAtMs) return;
      const rttMs = receivedAtMs - sentAtMs;
      samples = [...samples, { offsetMs: serverMs - (sentAtMs + rttMs / 2), rttMs }].slice(
        -MAX_SAMPLES,
      );
    },
    now: (): number => deviceNow() + (best()?.offsetMs ?? 0),
  };
}

export const serverClock = createServerClock();
