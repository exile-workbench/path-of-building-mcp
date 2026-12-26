// @layer unit. S41 R4a, AC65: which answers are kept, for whom, and how long, over a pool that answers from plain data.
import { randomBytes } from 'node:crypto';
import { fakeClock } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { EngineReply, Submitted } from './ask.ts';
import { IDLE_MS } from './engine.ts';
import { poolAsking } from './guarded-pool.ts';
import type { Pool } from './pool.ts';
import { lifeIn } from './pool.testkit.ts';
import type { EngineRequest } from './protocol.ts';
import { ANSWERS_KEPT, BYTES_KEPT, rememberingPool } from './remembering-pool.ts';

const boss = (value: string): Extract<EngineRequest, { readonly op: 'try' }> => ({
  ...{ op: 'try', xml: 'a build' },
  changes: [{ kind: 'config', option: 'enemyIsBoss', value }],
});
const ReplySchema = z.custom<EngineReply>();
const PoolSchema = z.custom<Pool>();
const saying = (value: unknown): EngineReply => ReplySchema.parse({ ok: true, value });
const lifeOf = (life: number): EngineReply =>
  saying({ base: { outputs: new Map([['Life', life]]) }, after: {}, notes: {} });

/** `says` answers the n-th request that reaches the pool. */
const over = (says: (nth: number) => EngineReply = lifeOf) => {
  const { clock, advance, pending } = fakeClock();
  const reached: string[] = [];
  let isStopped = false;
  const rest = PoolSchema.parse({
    stop: async () => {
      isStopped = true;
      return Promise.resolve();
    },
  });
  const pool = poolAsking(rest, async (game, { op }) => {
    reached.push(`${game} ${op}`);
    return Promise.resolve(says(reached.length));
  });
  const remembering = rememberingPool(pool, clock);
  const ask = async (request: EngineRequest, o: Partial<Submitted> = {}) =>
    await remembering.ask('poe2', request, { signal: new AbortController().signal, ...o });
  return {
    ...{ ask, reached, advance, pending, remembering },
    isStopped: () => isStopped,
    /** How many of two equal requests reached the pool. */
    twice: async (request: EngineRequest = boss('Uber')) => {
      await ask(request);
      await ask(request);
      return reached.length;
    },
  };
};

describe('an answer that was given before', () => {
  it('comes from memory whole, each time as a copy of its own', async () => {
    const t = over();

    const [first, second] = [await t.ask(boss('Uber')), await t.ask(boss('Uber'))];

    expect(second).toEqual(lifeOf(1));
    expect(second).not.toBe(first);
    expect(t.reached).toEqual(['poe2 try']);
  });

  it.each<[string, EngineRequest]>([
    ['another build, as a new import is', { ...boss('Uber'), xml: 'a build ' }],
    ['another change', boss('None')],
    ['another kind of request', { op: 'measure', xml: 'a build', changes: [] }],
  ])('is not given for %s', async (_, other) => {
    const t = over();
    await t.ask(boss('Uber'));

    expect(await t.ask(other)).toEqual(lifeOf(2));
  });

  it('is not given for the other game', async () => {
    const t = over();
    await t.ask(boss('Uber'));

    await t.remembering.ask('poe1', boss('Uber'), { signal: new AbortController().signal });

    expect(t.reached).toEqual(['poe2 try', 'poe1 try']);
  });

  it('is looked at by its caller, who can send it back to an engine', async () => {
    const t = over();
    const accepting = (life: number): Partial<Submitted> => ({
      accept: (value) => 'base' in value && lifeIn(value.base) === life,
    });
    await t.ask(boss('Uber'), accepting(1));

    expect(await t.ask(boss('Uber'), accepting(1))).toEqual(lifeOf(1));
    expect(await t.ask(boss('Uber'), accepting(2))).toEqual(lifeOf(2));
    expect(t.reached).toHaveLength(2);
  });

  it('that no caller looked at is not given to one who does', async () => {
    const t = over();
    await t.ask(boss('Uber'));

    await t.ask(boss('Uber'), { accept: () => true });

    expect(t.reached).toHaveLength(2);
  });

  it('does not reach a caller who went', async () => {
    const t = over();
    await t.ask(boss('Uber'));

    await t.ask(boss('Uber'), { signal: AbortSignal.abort() });

    expect(t.reached).toHaveLength(2);
  });
});

describe('an answer that is never kept', () => {
  const group = (failed: string | null) => ({ id: 'life', type: 'BASE', failed });
  const explained = (failed: string | null) => {
    const read = { groups: [group(null)], breakdowns: [{ groups: [group(failed)] }] };
    return saying({ base: { read }, after: null });
  };
  const loss = { ok: false, message: '', printed: [] } as const;

  it.each<[string, EngineReply]>([
    ['an error', { ...loss, code: 'bug' }],
    ['a build PoB refused', { ...loss, code: 'refused-by-pob' }],
    ['a timeout', { ...loss, code: 'engine-timeout' }],
    ['a dead engine', { ...loss, code: 'engine-died' }],
    ['a refused change', saying({ refused: { code: 'bad-arguments', message: '' } })],
    ['a row that ran out of memory', saying({ base: 'not enough memory', lines: [] })],
    ['a row that failed', saying({ base: new Map(), rows: [{ ok: false, message: 'x' }] })],
    ['a reading on which PoB fell over', explained('Modules/ModStore.lua:12: attempt to index')],
  ])('%s', async (_, reply) => {
    expect(await over(() => reply).twice()).toBe(2);
  });

  it('an import', async () => {
    const request = z.custom<EngineRequest>().parse({ op: 'import' });

    expect(await over().twice(request)).toBe(2);
  });

  it.each([
    'the main skill has no minion',
    'the main skill does not use the off-hand',
    'PoB calculated no main skill',
  ])('but one is whole that says of a reading: %s', async (said) => {
    expect(await over(() => explained(said)).twice()).toBe(1);
  });
});

describe('the memory', () => {
  it('holds a bounded number of answers and lets the longest unused go', async () => {
    const t = over();
    for (let i = 0; i < ANSWERS_KEPT; i += 1) {
      await t.ask(boss(String(i)));
    }
    await t.ask(boss('0'));
    await t.ask(boss('one more'));
    const before = t.reached.length;

    await t.ask(boss('0'));
    expect(t.reached).toHaveLength(before);
    await t.ask(boss('1'));
    expect(t.reached).toHaveLength(before + 1);
  });

  it('holds a bounded number of bytes', async () => {
    // Random bytes, which no packing makes smaller: two of them are more than it may hold.
    const large = randomBytes(Math.round(BYTES_KEPT * 0.6));
    const t = over(() => saying({ large }));
    await t.ask(boss('0'));
    await t.ask(boss('1'));

    await t.ask(boss('1'));
    expect(t.reached).toHaveLength(2);
    await t.ask(boss('0'));
    expect(t.reached).toHaveLength(3);
  });

  it('is let go once nothing was asked for as long as an engine waits, and at the stop', async () => {
    const t = over();
    await t.ask(boss('Uber'));
    await t.advance(IDLE_MS - 1);
    await t.ask(boss('Uber'));
    expect(t.reached).toHaveLength(1);

    await t.advance(IDLE_MS);
    expect(t.pending()).toBe(0);
    await t.ask(boss('Uber'));
    expect(t.reached).toHaveLength(2);

    await t.remembering.stop();
    expect([t.pending(), t.isStopped()]).toEqual([0, true]);
  });
});
