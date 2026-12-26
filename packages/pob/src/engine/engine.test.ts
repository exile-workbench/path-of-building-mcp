// @layer unit. S40 R3 to R6, AC30, AC31, AC42, AC43: the life of the engines on a fake clock and fake processes.
import { flush } from '@exile-workbench/config/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  answered,
  answerOf,
  DEADLINE_MS,
  DIRS,
  EXIT_WAIT_MS,
  got,
  IDLE_MS,
  lost,
  randomRun,
  REFUSED,
  rig,
  stepArbitrary,
  WAITS,
} from './fake-process.testkit.ts';

describe('the queue', () => {
  it('sends one request at a time, in order, each with an id of its own', async () => {
    const t = rig();
    const [a, b] = [t.ask('a'), t.ask('b')];

    expect(t.nth(1).dir).toBe(DIRS.poe2);
    expect(t.nth(1).xmls()).toEqual([]);
    t.nth(1).ready();
    expect(t.nth(1).xmls()).toEqual(['a']);
    t.nth(1).answer(answerOf('of a'));
    expect(t.nth(1).xmls()).toEqual(['a', 'b']);
    t.nth(1).answer(answerOf('of b'));
    await flush();

    expect([a(), b()]).toEqual([got('of a'), got('of b')]);
    expect(new Set(t.nth(1).ids()).size).toBe(2);
    expect(t.started()).toHaveLength(1);
    expect(t.nth(1).kills()).toBe(0);
  });

  it('a deadline ends the engine for its own request only', async () => {
    const t = rig();
    const slow = t.ask('slow');
    const waiting = t.ask('waiting');
    t.nth(1).ready();
    t.nth(1).print('working on it');
    await t.advance(DEADLINE_MS - 1);
    expect([slow(), waiting(), t.nth(1).kills()]).toEqual([WAITS, WAITS, 0]);

    await t.advance(1);
    expect(slow()).toEqual(lost('engine-timeout', { printed: ['working on it'] }));
    expect([waiting(), t.nth(1).kills(), t.started().length]).toEqual([WAITS, 1, 1]);

    t.nth(1).exit(1);
    t.nth(2).ready();
    expect(t.nth(2).xmls()).toEqual(['waiting']);
    t.nth(2).answer(answerOf('of waiting'));
    await flush();
    expect(waiting()).toEqual(got('of waiting'));
  });

  it('a request that waited longer than its deadline is not ended, and its own deadline starts at the engine', async () => {
    const t = rig();
    const first = t.ask('first', { deadlineMs: 5 * DEADLINE_MS });
    const second = t.ask('second');
    t.nth(1).ready();

    await t.advance(3 * DEADLINE_MS);
    expect([first(), second(), t.nth(1).kills()]).toEqual([WAITS, WAITS, 0]);
    t.nth(1).answer(answerOf('of first'));
    await t.advance(DEADLINE_MS - 1);
    expect([first(), second(), t.nth(1).kills()]).toEqual([got('of first'), WAITS, 0]);
    await t.advance(1);
    expect([second(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), 1]);
  });

  it('a process that never gets ready ends at the deadline of the request it was started for', async () => {
    const t = rig();
    const first = t.ask('first');
    const second = t.ask('second');

    await t.advance(DEADLINE_MS);
    expect([first(), second(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), WAITS, 1]);
    t.nth(1).exit(1);
    t.nth(2).ready();
    expect(t.nth(2).xmls()).toEqual(['second']);
  });
});

describe('an engine that dies', () => {
  it('answers from a new one and reports the second death with the last lines', async () => {
    const t = rig();
    const once = t.ask('once');
    const waiting = t.ask('waiting');
    t.nth(1).ready();
    t.nth(1).exit(5);
    t.nth(2).ready();
    expect(t.nth(2).xmls()).toEqual(['once']);
    t.nth(2).answer(answerOf('of once'));
    await flush();
    expect(once()).toEqual(got('of once'));

    t.nth(2).print('line of the first death');
    t.nth(2).exit(5);
    t.nth(3).ready();
    for (let i = 1; i <= 201; i += 1) {
      t.nth(3).print(`line ${String(i)}`);
    }
    await t.advance(1000);
    t.nth(3).exit(5);
    await flush();

    const printed = Array.from({ length: 200 }, (_, i) => `line ${String(i + 2)}`);
    expect(waiting()).toEqual(
      lost('engine-died', {
        printed,
        says: 'died twice on this request: the process ended by itself with exit code 5',
      }),
    );
    expect(t.started()).toHaveLength(3);
    const reason = 'the process ended by itself with exit code 5';
    expect(t.engines.state().lastDeath).toEqual({ atMonoMs: 1000, game: 'poe2', reason });
  });

  it('before it is ready counts as a death, twice and no more', async () => {
    const t = rig();
    const ask = t.ask('a');
    t.nth(1).exit(9);
    t.nth(2).print('no Path of Building here');
    t.nth(2).exit(9);
    await flush();

    expect(ask()).toEqual(lost('engine-died', { printed: ['no Path of Building here'] }));
    expect(t.started()).toHaveLength(2);
    expect(t.pending()).toBe(0);
  });

  it('a start that throws is a death too, and names no path in the state', async () => {
    const t = rig(() => () => {
      throw new Error('spawn B:/pob2 EPERM');
    });
    const [a, b] = [t.ask('a'), t.ask('b')];
    await flush();

    expect([a(), b()]).toEqual([lost('engine-died'), lost('engine-died')]);
    expect(t.engines.state().lastDeath?.reason).toBe('the process could not be started');
  });

  it('with no request starts nothing until the next one', async () => {
    const t = rig();
    t.ask('a');
    t.nth(1).ready();
    t.nth(1).answer(answerOf('of a'));
    t.nth(1).exit(3);
    await t.advance(IDLE_MS);
    expect([t.started().length, t.pending()]).toEqual([1, 0]);

    const later = t.ask('b');
    await t.nth(2).serve('of b');
    expect(later()).toEqual(got('of b'));
  });
});

describe('deadlines and idle', () => {
  it('ends the process and never runs two of one game', async () => {
    const t = rig();
    const late = t.ask('late');
    t.nth(1).ready();
    await t.advance(DEADLINE_MS);
    expect([late(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), 1]);
    const next = t.ask('next');
    expect(t.started()).toHaveLength(1);
    // A killed process that answers after all is not heard.
    t.nth(1).answer(answerOf('of late'));
    t.nth(1).exit(1);
    t.nth(2).ready();
    expect(t.nth(2).xmls()).toEqual(['next']);
    t.nth(2).answer(answerOf('of next'));
    await flush();
    expect(next()).toEqual(got('of next'));

    await t.advance(IDLE_MS - 1);
    expect(t.nth(2).kills()).toBe(0);
    await t.advance(1);
    expect(t.nth(2).kills()).toBe(1);

    // A request while the idle end runs: a new process, after the old one's exit.
    const during = t.ask('during');
    expect(t.started()).toHaveLength(2);
    t.nth(2).exit(1);
    await t.nth(3).serve('of during');
    expect(during()).toEqual(got('of during'));
    expect(t.alive(DIRS.poe2)).toHaveLength(1);
  });

  it('a request starts the idle time again', async () => {
    const t = rig();
    t.ask('a');
    t.nth(1).ready();
    t.nth(1).answer(answerOf('of a'));
    await t.advance(IDLE_MS - 1);
    t.ask('b');
    t.nth(1).answer(answerOf('of b'));
    await t.advance(IDLE_MS - 1);
    expect(t.nth(1).kills()).toBe(0);
    await t.advance(1);
    expect(t.nth(1).kills()).toBe(1);
    t.nth(1).exit(1);
    expect(t.engines.state()).toEqual({ alive: { poe1: 0, poe2: 0 }, lastDeath: null });
  });
});

describe('a failed answer', () => {
  const BUG = { ok: false, code: 'bug', message: 'nil value', printed: [] } as const;

  it.each([REFUSED, BUG])('replaces the engine, an ordinary answer keeps it: %o', async (bad) => {
    const t = rig();
    const asks = [t.ask('a'), t.ask('b'), t.ask('c')];
    await t.nth(1).serve('of a');
    expect([t.nth(1).xmls(), t.nth(1).kills()]).toEqual([['a', 'b'], 0]);
    t.nth(1).answer(bad);
    await flush();
    expect(asks.map((a) => a())).toEqual([got('of a'), answered(bad), WAITS]);
    expect([t.nth(1).xmls(), t.nth(1).kills(), t.started().length]).toEqual([['a', 'b'], 1, 1]);

    t.nth(1).exit(1);
    t.nth(2).ready();
    expect(t.nth(2).xmls()).toEqual(['c']);
    expect(t.engines.state().lastDeath).toBeNull();
  });
});

describe('an answer nobody asked for', () => {
  it('is dropped: a wrong id, a second answer, an answer before ready, a second ready', async () => {
    const t = rig();
    const [a, b] = [t.ask('a'), t.ask('b')];
    t.nth(1).answer(answerOf('too early'), 1);
    t.nth(1).ready();
    t.nth(1).answer(answerOf('wrong id'), 77);
    t.nth(1).ready();
    await flush();
    expect([a(), b(), t.nth(1).xmls()]).toEqual([WAITS, WAITS, ['a']]);

    const idOfA = t.nth(1).ids()[0];
    t.nth(1).answer(answerOf('of a'), idOfA);
    t.nth(1).answer(answerOf('of a again'), idOfA);
    await flush();
    expect([a(), b()]).toEqual([got('of a'), WAITS]);
    t.nth(1).answer(answerOf('of b'));
    t.nth(1).answer(answerOf('of b again'));
    await flush();
    expect(b()).toEqual(got('of b'));
    const stray = 'pob.engine-stray-answer';
    expect(t.warned).toEqual([stray, stray, 'pob.engine-stray-ready', stray, stray]);
    expect(t.nth(1).kills()).toBe(0);
  });

  it('alone does not hold an engine past the deadline', async () => {
    const t = rig();
    const ask = t.ask('a');
    t.nth(1).ready();
    t.nth(1).answer(answerOf('wrong id'), 77);
    await t.advance(DEADLINE_MS);
    expect([ask(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), 1]);
  });
});

describe("a caller's signal", () => {
  const GONE = new Error('the caller went away');

  it('aborted before the call starts nothing', async () => {
    const t = rig();
    const ask = t.ask('a', { signal: AbortSignal.abort(GONE) });
    await flush();
    expect([ask(), t.started().length]).toEqual([{ kind: 'rejected', error: GONE }, 0]);
  });

  it('while waiting takes the request out of the queue', async () => {
    const t = rig();
    const caller = new AbortController();
    t.ask('a');
    const left = t.ask('left', { signal: caller.signal });
    t.ask('c');
    t.nth(1).ready();
    caller.abort(GONE);
    await flush();
    expect(left()).toEqual({ kind: 'rejected', error: GONE });

    t.nth(1).answer(answerOf('of a'));
    expect(t.nth(1).xmls()).toEqual(['a', 'c']);
    expect(t.nth(1).kills()).toBe(0);
  });

  it('while the engine starts leaves the start to the next request, with its own deadline', async () => {
    const t = rig();
    const caller = new AbortController();
    t.ask('left', { signal: caller.signal });
    await t.advance(DEADLINE_MS - 1);
    caller.abort(GONE);
    await t.advance(1);
    const next = t.ask('next');
    await t.advance(DEADLINE_MS - 1);
    expect([t.nth(1).kills(), next()]).toEqual([0, WAITS]);
    t.nth(1).ready();
    expect(t.nth(1).xmls()).toEqual(['next']);
    expect(t.started()).toHaveLength(1);
  });

  it('while running lets the caller go at once and the engine finish, its answer unused', async () => {
    const t = rig();
    const caller = new AbortController();
    const left = t.ask('left', { signal: caller.signal });
    const next = t.ask('next');
    t.nth(1).ready();
    caller.abort(GONE);
    await flush();
    expect(left()).toEqual({ kind: 'rejected', error: GONE });
    expect([t.nth(1).xmls(), t.nth(1).kills()]).toEqual([['left'], 0]);

    t.nth(1).answer(answerOf('of left'));
    t.nth(1).answer(answerOf('of next'));
    await flush();
    expect(next()).toEqual(got('of next'));
  });

  it('while running keeps the deadline, and a death sends nothing again', async () => {
    const t = rig();
    const caller = new AbortController();
    t.ask('left', { signal: caller.signal });
    t.nth(1).ready();
    caller.abort(GONE);
    await t.advance(DEADLINE_MS);
    expect(t.nth(1).kills()).toBe(1);
    t.nth(1).exit(1);

    const second = new AbortController();
    t.ask('left too', { signal: second.signal });
    t.nth(2).ready();
    second.abort(GONE);
    t.nth(2).exit(5);
    await flush();
    expect(t.started()).toHaveLength(2);
  });
});

describe('the stop', () => {
  it('answers off, starts none and never runs a second beside a stuck one', async () => {
    const t = rig();
    const asks = [t.ask('running'), t.ask('waiting')];
    t.nth(1).ready();
    const stopped = t.stop();
    await flush();
    expect(asks.map((a) => a())).toEqual([lost('off'), lost('off')]);
    expect([t.nth(1).kills(), stopped()]).toEqual([1, false]);
    t.nth(1).exit(1);
    const after = t.ask('after');
    await flush();
    expect([stopped(), after()]).toEqual([true, lost('off')]);
    expect([t.started().length, t.pending()]).toEqual([1, 0]);

    const s = rig();
    const late = s.ask('late');
    const waiting = s.ask('waiting');
    s.nth(1).ready();
    await s.advance(DEADLINE_MS + EXIT_WAIT_MS - 1);
    expect([late(), waiting()]).toEqual([lost('engine-timeout'), WAITS]);
    await s.advance(1);
    const refused = s.ask('refused');
    await s.advance(IDLE_MS);
    const stuck = lost('off', { says: 'still there' });
    expect([waiting(), refused()]).toEqual([stuck, stuck]);
    expect([s.started().length, s.engines.state().alive.poe2]).toEqual([1, 1]);

    // The exit comes at last: the game works again.
    s.nth(1).exit(1);
    const again = s.ask('again');
    await s.nth(2).serve('of again');
    expect(again()).toEqual(got('of again'));
  });

  it('with no process resolves at once, and twice', async () => {
    const t = rig();
    const [first, second] = [t.stop(), t.stop()];
    await flush();
    expect([first(), second(), t.started().length]).toEqual([true, true, 0]);
  });

  it('waits for both games, which run side by side', async () => {
    const t = rig();
    t.ask('one', { game: 'poe1' });
    t.ask('two', { game: 'poe2' });
    expect(t.started().map((p) => p.dir)).toEqual([DIRS.poe1, DIRS.poe2]);
    expect(t.engines.state().alive).toEqual({ poe1: 1, poe2: 1 });

    const stopped = t.stop();
    t.nth(1).exit(1);
    await flush();
    expect(stopped()).toBe(false);
    t.nth(2).exit(1);
    await flush();
    expect(stopped()).toBe(true);
  });

  it('gives a process that does not exit up after 10 s', async () => {
    const t = rig();
    t.ask('a');
    const stopped = t.stop();
    await t.advance(EXIT_WAIT_MS - 1);
    expect(stopped()).toBe(false);
    await t.advance(1);
    expect([stopped(), t.warned]).toEqual([true, ['pob.engine-stuck']]);
  });

  it('a kill that throws is logged and still waits for the exit', async () => {
    const t = rig((start) => (dir, events) => ({
      ...start(dir, events),
      kill: () => {
        throw new Error('kill EPERM');
      },
    }));
    const ask = t.ask('a');
    const stopped = t.stop();
    await flush();
    expect([ask(), stopped(), t.warned]).toEqual([lost('off'), false, ['pob.engine-error']]);
    t.nth(1).exit(1);
    await flush();
    expect(stopped()).toBe(true);
  });
});

describe('any run of events', () => {
  it('never holds two processes of one game, sends a request twice at most and leaves no caller waiting', async () => {
    const steps = stepArbitrary();
    let replaced = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(steps, { minLength: 20, maxLength: 80, size: 'max' }),
        fc.array(steps, { maxLength: 10 }),
        async (before, after) => {
          const seen = await randomRun(before, after);

          expect(seen.mostAlive).toBeLessThanOrEqual(1);
          expect(seen.mostSent).toBeLessThanOrEqual(2);
          expect(seen).toMatchObject({ miscounted: 0, waiting: 0, stopped: true, startedLate: 0 });
          replaced += Math.max(0, seen.started - 2);
        },
      ),
      { numRuns: 200, seed: 40 },
    );
    // Runs that never replaced an engine would prove nothing.
    expect(replaced).toBeGreaterThan(200);
  });
});
