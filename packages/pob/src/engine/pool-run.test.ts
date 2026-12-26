// @layer unit. S41 R3, R28 to R32 and its invariants: random runs of the pool, each named by its seed.
import { describe, expect, it } from 'vitest';
import { randomPoolRun } from './pool-run.testkit.ts';

describe('any run of the pool', () => {
  it('keeps every invariant at every instant, over 600 seeds', async () => {
    const broken: string[] = [];
    const seen = {
      starts: 0,
      mostAlive: 0,
      refused: 0,
      off: 0,
      retried: 0,
      stuck: 0,
      busy: 0,
      stops: 0,
    };
    for (let seed = 1; seed <= 600; seed += 1) {
      const run = await randomPoolRun(seed);
      broken.push(...run.broken.map((what) => `seed ${String(seed)}: ${what}`));
      seen.starts += run.starts;
      seen.mostAlive = Math.max(seen.mostAlive, run.mostAlive);
      seen.refused += run.refused;
      seen.off += run.off;
      seen.retried += run.retried;
      seen.stuck += run.stuck;
      seen.busy += run.busy;
      seen.stops += run.stoppedInside;
    }

    expect(broken.slice(0, 20)).toEqual([]);
    // Runs that never came there would prove nothing.
    expect(seen.mostAlive).toBe(6);
    expect(
      Math.min(seen.refused, seen.off, seen.retried, seen.stuck, seen.busy, seen.stops),
    ).toBeGreaterThan(50);
    expect(seen.starts).toBeGreaterThan(1800);
  }, 20_000);
});
