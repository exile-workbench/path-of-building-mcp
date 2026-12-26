// @layer unit. S41 R24 to R26, AC24, AC25, AC43, AC44, AC50: the held runs on a fake clock, with work the test moves by hand.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import type { FakeClock } from '@exile-workbench/config/testing';
import { PobStatusSchema } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { createRuns } from './runs.ts';
import type { Runs } from './runs.ts';

type Ask = Parameters<Runs['start']>[0];
type Context = Parameters<Ask['work']>[0];

const WAIT_MS = 45_000;
const LIMIT_MS = 900_000;
const MIB = 1024 * 1024;

/** A piece of work that does what the test says, and ends by itself once its signal falls. */
type Played = {
  readonly ask: Ask;
  /** Null until it was started. */
  readonly context: () => Context;
  readonly finish: (value: unknown) => void;
  readonly fail: (error: Error) => void;
  readonly starts: () => number;
};

const played = (over: Partial<Omit<Ask, 'work'>> = {}): Played => {
  const contexts: Context[] = [];
  const end = Promise.withResolvers<unknown>();
  return {
    ask: {
      command: 'rank',
      args: { build_id: 'b1' },
      limit: { ms: LIMIT_MS, from: 'first-row' },
      ...over,
      work: async (context) => {
        contexts.push(context);
        context.signal.addEventListener('abort', () => {
          end.resolve('cut');
        });
        return end.promise;
      },
    },
    context: () => {
      const [first] = contexts;
      if (first === undefined) {
        throw new Error('the work was not started');
      }
      return first;
    },
    finish: end.resolve,
    fail: end.reject,
    starts: () => contexts.length,
  };
};

type Rig = {
  readonly runs: Runs;
  readonly time: FakeClock;
  /** Starts it and lets its work begin. */
  readonly begin: (work: Played) => Promise<string>;
};

const rig = (): Rig => {
  const time = fakeClock();
  let last = 0;
  const runs = createRuns({
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    newId: () => {
      last += 1;
      return `r${String(last)}`;
    },
  });
  return {
    runs,
    time,
    begin: async (work) => {
      const started = runs.start(work.ask);
      await flush();
      if (!started.ok) {
        throw new Error(started.error.message);
      }
      return started.value.runId;
    },
  };
};

const caller = (): AbortSignal => new AbortController().signal;
const now = { waitMs: 0, signal: new AbortController().signal } as const;

describe('a long run', () => {
  it('answers the finished rows and the steps done within the wait and the rest later', async () => {
    const { runs, time, begin } = rig();
    const work = played();
    const id = await begin(work);
    const { report, step, expectRows, open } = work.context();

    expect(runs.live()).toEqual([
      { runId: 'r1', command: 'rank', state: 'running', done: 0, steps: 0, left: null },
    ]);
    step('the list is resolved');
    open('the base');
    expectRows(3);
    report('row 1');
    const early = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    await time.advance(WAIT_MS - 1);
    report('row 2');
    await time.advance(1);
    expect(await early).toEqual({
      ok: true,
      value: {
        runId: 'r1',
        command: 'rank',
        args: { build_id: 'b1' },
        state: 'running',
        endedBy: null,
        head: 'the base',
        rows: ['row 1', 'row 2'],
        steps: ['the list is resolved'],
        left: 1,
        result: null,
      },
    });

    const later = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    report('row 3');
    work.finish('the table');
    await flush();
    expect(await later).toMatchObject({
      value: {
        state: 'finished',
        endedBy: null,
        rows: ['row 1', 'row 2', 'row 3'],
        left: 0,
        result: { ok: true, value: 'the table' },
      },
    });
    expect(time.pending()).toBe(0);
  });

  it('with no wait is read as it stands, and its counts fit GET /pob/status', async () => {
    const { runs, begin } = rig();
    const work = played({ limit: { ms: LIMIT_MS, from: 'start' } });
    const id = await begin(work);
    work.context().step('GGG answered');

    expect(await runs.read(id, now)).toMatchObject({ value: { state: 'running', rows: [] } });
    const fields = PobStatusSchema.safeParse({
      engines: { poe1: 0, poe2: 1 },
      builds: 1,
      brokenFiles: [],
      commits: { poe1: 'a', poe2: 'b' },
      lastDeath: null,
      runs: runs.live(),
    });
    expect(fields.success).toBe(true);
    expect(runs.live()).toMatchObject([{ done: 0, steps: 1, left: null }]);
  });

  it('whose work throws is finished with the error, keeps its rows and frees its place', async () => {
    const { runs, begin } = rig();
    const work = played();
    const id = await begin(work);
    work.context().report('row 1');
    const reading = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    const error = new Error('a bug');
    work.fail(error);

    expect(await reading).toMatchObject({
      value: { state: 'finished', endedBy: null, rows: ['row 1'], result: { ok: false, error } },
    });
    const again = played();
    expect(runs.start(again.ask)).toEqual({ ok: true, value: { runId: 'r2', attached: false } });
  });

  it('is not moved by a report that comes after its end', async () => {
    const { runs, begin } = rig();
    const work = played();
    const id = await begin(work);
    const { report, step, expectRows } = work.context();
    work.finish('done');
    await flush();
    report('late');
    step('late');
    expectRows(9);

    expect(await runs.read(id, now)).toMatchObject({ value: { rows: [], steps: [], left: null } });
  });
});

describe('a cancel', () => {
  it('names the rest, and a caller that left cancels nothing', async () => {
    const { runs, time, begin } = rig();
    const work = played();
    const id = await begin(work);
    work.context().expectRows(5);
    work.context().report('row 1');

    const leaving = new AbortController();
    const gone = runs.read(id, { waitMs: WAIT_MS, signal: leaving.signal });
    const staying = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    const left = new Error('the client went away');
    leaving.abort(left);
    await expect(gone).rejects.toBe(left);
    expect(work.context().signal.aborted).toBe(false);
    expect(runs.live()).toMatchObject([{ state: 'running', done: 1, left: 4 }]);
    work.context().report('row 2');

    const cancelling = runs.read(id, { waitMs: WAIT_MS, signal: caller(), cancel: true });
    const ended = {
      ok: true,
      value: { state: 'cancelled', endedBy: 'cancelled', rows: ['row 1', 'row 2'], left: 3 },
    };
    expect(await cancelling).toMatchObject(ended);
    expect(await staying).toMatchObject(ended);
    expect(work.context().signal.reason).toMatchObject({ code: 'cancelled', message: 'cancelled' });
    expect(time.pending()).toBe(0);
  });

  it('of a finished run changes nothing', async () => {
    const { runs, begin } = rig();
    const work = played();
    const id = await begin(work);
    work.finish('done');
    await flush();

    expect(await runs.read(id, { ...now, cancel: true })).toMatchObject({
      value: { state: 'finished', endedBy: null, result: { ok: true, value: 'done' } },
    });
  });

  it('leaves the place to a new equal call, which is not handed the cancelled run', async () => {
    const { runs, begin } = rig();
    const work = played();
    const id = await begin(work);
    const cancelling = runs.read(id, { ...now, cancel: true });

    expect(runs.start(played().ask)).toMatchObject({ value: { runId: 'r2', attached: false } });
    expect(await cancelling).toMatchObject({ value: { runId: 'r1', state: 'cancelled' } });
  });
});

describe('the limit', () => {
  it('ends the run 900 s after its first row or its start, as asked, and counts the rest', async () => {
    const { runs, time, begin } = rig();
    const fromRow = played();
    const fromStart = played({ command: 'upgrades', limit: { ms: LIMIT_MS, from: 'start' } });
    const ids = [await begin(fromRow), await begin(fromStart)] as const;
    fromRow.context().expectRows(4);

    await time.advance(500_000);
    fromRow.context().report('row 1');
    await time.advance(100_000);
    fromRow.context().report('row 2');
    await time.advance(299_999);
    expect(runs.live()).toMatchObject([{ state: 'running' }, { state: 'running' }]);
    await time.advance(1);
    expect(await runs.read(ids[1], now)).toMatchObject({
      value: { state: 'finished', endedBy: 'out-of-time', rows: [], left: null },
    });

    await time.advance(499_999);
    expect(await runs.read(ids[0], now)).toMatchObject({ value: { state: 'running' } });
    await time.advance(1);
    expect(await runs.read(ids[0], now)).toMatchObject({
      value: { state: 'finished', endedBy: 'out-of-time', rows: ['row 1', 'row 2'], left: 2 },
    });
    expect(fromRow.context().signal.reason).toMatchObject({
      code: 'out-of-time',
      message: 'out of time',
    });
  });

  it.each([
    ['before the limit is a whole run', 'row first', { endedBy: null, left: 0 }],
    ['after it is one that is left', 'limit first', { endedBy: 'out-of-time', left: 1 }],
  ])('at the instant of the last row: a row %s', async (_, order, expected) => {
    const { runs, time, begin } = rig();
    const work = played({ limit: { ms: LIMIT_MS, from: 'start' } });
    // The row and the limit fall due at one instant, the timer that was armed first goes first.
    const last = (): void => {
      if (!work.context().signal.aborted) {
        work.context().report('row 1');
        work.finish('whole');
      }
    };
    if (order === 'row first') {
      time.clock.setTimer(LIMIT_MS, last);
    }
    const id = await begin(work);
    work.context().expectRows(1);
    if (order === 'limit first') {
      time.clock.setTimer(LIMIT_MS, last);
    }
    await time.advance(LIMIT_MS);

    const held = await runs.read(id, now);
    expect(held).toMatchObject({ value: { state: 'finished', ...expected } });
    expect(held.ok ? held.value.rows.length + (held.value.left ?? 0) : null).toBe(1);
  });
});

describe('an unknown run', () => {
  it('is refused, after 20 runs and 64 MB too', async () => {
    const { runs, time, begin } = rig();
    const one = async (value: unknown): Promise<string> => {
      const work = played();
      const id = await begin(work);
      work.finish(value);
      await flush();
      return id;
    };
    const refusalOf = async (id: string): Promise<string> => {
      const held = await runs.read(id, now);
      return held.ok ? 'it is held' : `${held.error.code}: ${held.error.message}`;
    };
    expect(await refusalOf('r999')).toMatch(/^unknown-run: .*less than a minute ago/u);

    for (let i = 1; i <= 20; i += 1) {
      await one(i);
    }
    expect(await runs.read('r1', now)).toMatchObject({ value: { runId: 'r1' } });
    await one(21);
    await time.advance(180_000);
    expect(await refusalOf('r1')).toMatch(/^unknown-run: .*started 3 min ago/u);
    expect(runs.live()).toHaveLength(20);

    await one('x'.repeat(40 * MIB));
    expect(runs.live()).toHaveLength(20);
    await one(new Map([['in a map', 'y'.repeat(30 * MIB)]]));
    expect(runs.live().map(({ runId }) => runId)).toEqual(['r23']);
  });

  it('a head that stands in place of another is counted once', async () => {
    const { runs, begin } = rig();
    const first = played();
    const id = await begin(first);
    first.finish('done');
    await flush();

    const second = played();
    await begin(second);
    for (let i = 0; i < 3; i += 1) {
      second.context().open('x'.repeat(30 * MIB));
    }
    second.finish('done');
    await flush();

    expect((await runs.read(id, now)).ok).toBe(true);
  });

  it('is never the one that just ended, however big it is', async () => {
    const { runs, begin } = rig();
    const work = played();
    const id = await begin(work);
    work.context().report('x'.repeat(65 * MIB));
    const reading = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    work.finish('done');

    expect((await reading).ok).toBe(true);
    expect((await runs.read(id, now)).ok).toBe(true);
  });
});

describe('an equal call', () => {
  it('attaches to the live run, and a fifth run is busy', async () => {
    const { runs, begin } = rig();
    const args = { build_id: 'b1', by: [{ stat: 'damage', weight: 1 }], wait_s: 45, rows: 20 };
    const work = played({ args });
    // Before its work has begun, and while somebody waits for it.
    expect(runs.start(work.ask)).toEqual({ ok: true, value: { runId: 'r1', attached: false } });
    const equal = { rows: 5, wait_s: 0, by: [{ weight: 1, stat: 'damage' }], build_id: 'b1' };
    const attached = { ok: true, value: { runId: 'r1', attached: true } };
    expect(runs.start(played({ args: equal }).ask)).toEqual(attached);
    await flush();
    const waiting = runs.read('r1', { waitMs: WAIT_MS, signal: caller() });
    const second = played({ args: equal });
    expect(runs.start(second.ask)).toEqual(attached);
    expect([work.starts(), second.starts()]).toEqual([1, 0]);

    work.context().expectRows(7);
    work.context().report('row 1');
    await begin(played({ args: { ...args, build_id: 'b2' } }));
    await begin(played({ command: 'defence', args }));
    const fourth = played({ args: { ...args, by: 'damage' } });
    await begin(fourth);
    fourth.context().step('the list is resolved');
    const fifth = played({ args: { build_id: 'b5' } });
    expect(runs.start(fifth.ask)).toEqual({
      ok: false,
      error: {
        code: 'busy',
        message:
          '`rank` was not started, 4 runs are at work: r1 (rank: 1 rows done, 6 left); r2 (rank: 0 rows done, how many are left is not known yet); r3 (defence: 0 rows done, how many are left is not known yet); r4 (rank: 0 rows done, 1 steps done, how many are left is not known yet).',
        hint: '`run` with one of these ids reads it, with `cancel` it ends it',
      },
    });
    expect(runs.start(played({ args: equal }).ask)).toEqual(attached);

    work.finish('done');
    expect(await waiting).toMatchObject({ value: { state: 'finished' } });
    expect(runs.start(fifth.ask)).toMatchObject({ value: { attached: false } });
  });
});

describe('the stop', () => {
  it('ends the live runs as off with their rows and takes no new one', async () => {
    const { runs, time, begin } = rig();
    const [one, two] = [played(), played({ command: 'defence' })];
    const id = await begin(one);
    await begin(two);
    one.context().report('row 1');
    const reading = runs.read(id, { waitMs: WAIT_MS, signal: caller() });
    const unborn = played({ command: 'compare' });
    runs.start(unborn.ask);
    await runs.stop();

    expect(await reading).toMatchObject({
      value: { state: 'cancelled', endedBy: 'off', rows: ['row 1'] },
    });
    expect(unborn.starts()).toBe(0);
    expect(runs.live().map(({ state }) => state)).toEqual(['cancelled', 'cancelled', 'cancelled']);
    expect(runs.start(played().ask)).toMatchObject({ error: { code: 'off' } });
    expect(time.pending()).toBe(0);
  });
});
