// @layer unit. The runs past the four places: they wait in order, are read and ended there, and their time counts from their own start.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { caller, LIMIT_MS, now, played, rig, type Played } from './runs.testkit.ts';

type Over = Parameters<typeof played>[0];

/** The n-th call, from 1: each asks for another build. */
const nth = (n: number, over: Over = {}): Played =>
  played({ command: 'upgrades', args: { build_id: `b${String(n)}` }, ...over });

const calls = (count: number, over: Over = {}): readonly Played[] =>
  Array.from({ length: count }, (_, i) => nth(i + 1, over));

const started = (works: readonly Played[]): readonly number[] => works.map((work) => work.starts());

describe('six long runs at once', () => {
  it('are all taken, two of them wait, and each starts when one before it ends', async () => {
    const { runs, begin } = rig();
    const works = calls(6);
    const ids = await Promise.all(works.map(begin));

    expect(ids).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
    expect(started(works)).toEqual([1, 1, 1, 1, 0, 0]);
    expect(runs.live().map(({ state, behind }) => [state, behind])).toEqual([
      ...Array.from({ length: 4 }, () => ['running', undefined]),
      ['queued', 4],
      ['queued', 5],
    ]);

    works[1]?.finish('done');
    await flush();
    expect(started(works)).toEqual([1, 1, 1, 1, 1, 0]);
    expect(await runs.read('r6', now())).toMatchObject({ value: { state: 'queued', behind: 4 } });
    for (const work of works) {
      work.finish('done');
      await flush();
    }
    expect(runs.live().map(({ state }) => state)).toEqual(works.map(() => 'finished'));
  });

  it('a waiting one is ended by a cancel at once, never starts and leaves its turn to the next', async () => {
    const { runs, begin } = rig();
    const works = calls(6);
    await Promise.all(works.map(begin));
    const reading = runs.read('r5', { waitMs: 45_000, signal: caller() });

    expect(await runs.read('r5', { ...now(), cancel: true })).toMatchObject({
      value: { state: 'cancelled', endedBy: 'cancelled', rows: [] },
    });
    expect(await reading).toMatchObject({ value: { state: 'cancelled' } });
    works[0]?.finish('done');
    await flush();
    expect(started(works)).toEqual([1, 1, 1, 1, 0, 1]);
  });

  it('one that is cancelled at work keeps its place until its work settled', async () => {
    const { runs, begin } = rig();
    const slow = Promise.withResolvers<unknown>();
    const stubborn = { ...nth(1).ask, work: async () => slow.promise };
    runs.start(stubborn);
    const works = [2, 3, 4, 5].map((n) => nth(n));
    await Promise.all(works.map(begin));
    await runs.read('r1', { ...now(), cancel: true });
    // A new call looks for free places too.
    await begin(nth(6));
    expect(started(works)).toEqual([1, 1, 1, 0]);

    slow.resolve('late');
    await flush();
    expect(started(works)).toEqual([1, 1, 1, 1]);
  });

  it('a call that comes in the breath of an end does not pass the one that waits', async () => {
    const { runs, begin } = rig();
    const works = calls(5);
    await Promise.all(works.map(begin));
    const late = nth(6);
    works[0]?.finish('done');
    // One by one through the steps of the end: whenever it comes, it is behind.
    await Promise.resolve();
    runs.start(late.ask);
    await flush();

    expect([...started(works), late.starts()]).toEqual([1, 1, 1, 1, 1, 0]);
  });

  it('the time of a run is counted from its own start', async () => {
    const { runs, time, begin } = rig();
    const works = calls(4);
    await Promise.all(works.map(begin));
    const fifth = nth(5, { limit: { ms: LIMIT_MS, from: 'start' } });
    await begin(fifth);
    await time.advance(3 * LIMIT_MS);
    expect(await runs.read('r5', now())).toMatchObject({ value: { state: 'queued' } });

    works[0]?.finish('done');
    await flush();
    await time.advance(LIMIT_MS - 1);
    expect(await runs.read('r5', now())).toMatchObject({ value: { state: 'running' } });
    await time.advance(1);
    expect(await runs.read('r5', now())).toMatchObject({ value: { endedBy: 'out-of-time' } });
  });

  it('an equal call joins the one that waits, and the stop ends it as off with no start', async () => {
    const { runs, begin } = rig();
    const works = calls(5);
    await Promise.all(works.map(begin));

    expect(runs.start(nth(5).ask)).toEqual({ ok: true, value: { runId: 'r5', attached: true } });
    const reading = runs.read('r5', { waitMs: 45_000, signal: caller() });
    await runs.stop();
    expect(await reading).toMatchObject({ value: { state: 'cancelled', endedBy: 'off' } });
    expect(started(works)).toEqual([1, 1, 1, 1, 0]);
  });
});

describe('a quick run', () => {
  it('starts beside four long ones, and four quick ones keep no long one waiting', async () => {
    const { runs, begin } = rig();
    await Promise.all(calls(5).map(begin));
    const quick = calls(5, { command: 'price', kind: 'quick' });
    await Promise.all(quick.map(begin));

    expect(started(quick)).toEqual([1, 1, 1, 1, 0]);
    // Only those of its own kind are before it.
    expect(runs.live().at(-1)).toMatchObject({ command: 'price', state: 'queued', behind: 4 });
  });
});

describe('a full line', () => {
  it('refuses the 65th that would wait, and takes it once one has ended', async () => {
    const { runs, begin } = rig();
    const works = calls(68);
    await Promise.all(works.map(begin));
    const over = nth(69);
    works[0]?.context().report('row 1');

    expect(runs.start(over.ask)).toEqual({
      ok: false,
      error: {
        code: 'busy',
        message:
          '`upgrades` was not started: 4 runs are at work and 64 wait behind them, no more fit. At work: r1 (upgrades: 1 rows done, how many are left is not known yet); r2 (upgrades: 0 rows done, how many are left is not known yet); r3 (upgrades: 0 rows done, how many are left is not known yet); r4 (upgrades: 0 rows done, how many are left is not known yet).',
        hint: '`run` with one of these ids waits for it, with `cancel` it ends it. Then ask the same again',
      },
    });
    expect(runs.start(nth(69, { command: 'price', kind: 'quick' }).ask).ok).toBe(true);
    await runs.read('r1', { waitMs: 45_000, signal: caller(), cancel: true });
    expect(runs.start(over.ask).ok).toBe(true);
  });
});

describe('what a run needs', () => {
  it('is kept from the call until its end, also while it waits, and once for equal calls', async () => {
    const { runs, begin } = rig();
    const held: string[] = [];
    const pin = (name: string) => (): (() => void) => {
      held.push(name);
      return () => {
        held.splice(held.indexOf(name), 1);
      };
    };
    const works = [1, 2, 3, 4, 5, 6].map((n) => nth(n, { pin: pin(String(n)) }));
    await Promise.all(works.map(begin));
    runs.start(nth(5, { pin: pin('5 again') }).ask);
    expect(held).toEqual(['1', '2', '3', '4', '5', '6']);

    works[0]?.finish('done');
    await runs.read('r6', { waitMs: 45_000, signal: caller(), cancel: true });
    await flush();
    expect(held).toEqual(['2', '3', '4', '5']);
  });
});
