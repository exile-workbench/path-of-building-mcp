// @layer module. S43 R29, R29b, AC41 as a model: another program writes, replaces or takes away the file before and after every single call of a replace and of the start after it.
import { beforeAll, describe, expect, it } from 'vitest';
import { instantsOf, nameOf, OTHERS, placesOf, Run, STOP, Sweep } from './replace-model.testkit.ts';

/** How many instants a sweep tries at the least, by the way: fewer, and it no longer reaches every call. */
const AT_LEAST = { writes: 850, replaces: 850, removes: 725, 'writes by a handle': 980 } as const;

// One case per way, so that no case holds the whole sweep.
describe.each(OTHERS)('a replace on a disk that another program shares: it %s', (how) => {
  let calls: readonly string[] = [];

  beforeAll(async () => {
    calls = await new Run().replace([]);
  });

  it('keeps the bytes of both at any call', async () => {
    const sweep = new Sweep();
    for (const place of placesOf(calls)) {
      const run = new Run();
      const other = {
        ...place,
        act: { kind: 'other', run: run.other(how, place, calls) },
      } as const;
      const after = await run.replace([other]);
      await sweep.end(run, `${how}, ${nameOf(calls, other)}`);
      for (const second of instantsOf(after, place.call + 1)) {
        const again = new Run();
        const first = {
          ...place,
          act: { kind: 'other', run: again.other(how, place, calls) },
        } as const;
        await again.replace([first, { ...second, act: STOP }]);
        const name = `${how}, ${nameOf(calls, first)}, then ${nameOf(after, { ...second, act: STOP })}`;
        await sweep.end(again, name);
      }
    }
    expect(sweep.lost).toEqual([]);
    expect(sweep.tried).toBeGreaterThan(AT_LEAST[how]);
  });

  it('keeps the bytes of both at any call of the start after a stop', async () => {
    const sweep = new Sweep();
    for (const place of placesOf(calls)) {
      const stop = { ...place, act: STOP } as const;
      const first = new Run();
      await first.replace([stop]);
      const finishing = await first.finish();
      for (const second of instantsOf(finishing)) {
        const run = new Run();
        await run.replace([stop]);
        const other = {
          ...second,
          act: { kind: 'other', run: run.other(how, second, finishing) },
        } as const;
        await run.finish([other]);
        await sweep.end(run, `${nameOf(calls, stop)}, then ${how}, ${nameOf(finishing, other)}`);
      }
    }
    expect(sweep.lost).toEqual([]);
    expect(sweep.tried).toBeGreaterThan(630);
  });

  it('keeps the bytes of both after a call that failed', async () => {
    const sweep = new Sweep();
    for (const place of placesOf(calls)) {
      const fail = { ...place, act: { kind: 'fail', code: 'EIO' } } as const;
      const after = await new Run().replace([fail]);
      for (const second of instantsOf(after, place.call + 1)) {
        const run = new Run();
        const other = {
          ...second,
          act: { kind: 'other', run: run.other(how, second, after) },
        } as const;
        await run.replace([fail, other]);
        await sweep.end(run, `${nameOf(calls, fail)}, then ${how}, ${nameOf(after, other)}`);
      }
    }
    expect(sweep.lost).toEqual([]);
    expect(sweep.tried).toBeGreaterThan(380);
  });
});
