// @layer module. S43 R29, R29b, AC36, AC61 as a model: the disk stops or fails before and after every single call of a replace and of the start after it.
import { beforeAll, describe, expect, it } from 'vitest';
import { instantsOf, nameOf, placesOf, Run, STOP, Sweep } from './replace-model.testkit.ts';

const CODES = ['EBUSY', 'EIO'] as const;

describe('a replace on a disk that stops or fails', () => {
  let calls: readonly string[] = [];

  beforeAll(async () => {
    calls = await new Run().replace([]);
  });

  it('keeps the old bytes over a stop at every call, and over a second stop at every call of the start', async () => {
    const sweep = new Sweep();
    for (const place of placesOf(calls)) {
      const stop = { ...place, act: STOP } as const;
      const run = new Run();
      await run.replace([stop]);
      const finishing = await sweep.end(run, nameOf(calls, stop));
      for (const second of instantsOf(finishing)) {
        const again = new Run();
        await again.replace([stop]);
        await again.finish([{ ...second, act: STOP }]);
        const name = `${nameOf(calls, stop)}, then ${nameOf(finishing, { ...second, act: STOP })}`;
        await sweep.end(again, name);
      }
    }
    expect(sweep.lost).toEqual([]);
    expect(sweep.tried).toBeGreaterThan(700);
  });

  it('keeps the old bytes over a failure of every call, and over a stop at every call after it', async () => {
    const sweep = new Sweep();
    for (const place of placesOf(calls)) {
      for (const code of CODES) {
        // EBUSY for good: the three tries more fail too.
        const fail = { ...place, act: { kind: 'fail', code }, times: 4 } as const;
        const run = new Run();
        const after = await run.replace([fail]);
        await sweep.end(run, `${code} ${nameOf(calls, fail)}`);
        for (const second of instantsOf(after, place.call + 1)) {
          const again = new Run();
          await again.replace([fail, { ...second, act: STOP }]);
          const name = `${code} ${nameOf(calls, fail)}, then ${nameOf(after, { ...second, act: STOP })}`;
          await sweep.end(again, name);
        }
      }
    }
    expect(sweep.lost).toEqual([]);
    expect(sweep.tried).toBeGreaterThan(900);
  });
});
