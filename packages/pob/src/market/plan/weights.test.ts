// @layer unit. S42 R6, R6a, AC42: the weights of a slot over an engine the test plays, by the real ruler.
import type { Result } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { Refusal } from '../../answers/answer.ts';
import { buildOf, corpusState } from '../../answers/answers.testkit.ts';
import { RunEnd } from '../../runs/runs.ts';
import type { LineGain } from '../../engine/weights-request.ts';
import type { SlotRow } from '../types.ts';
import { slotRowOf } from './slots.ts';
import { createWeights, type WeighedPage, type WeighPage, type WeightsAsk } from './weights.ts';

const PAGE = 20;
const STATE = corpusState('p2-flameblast');

const rowOf = (slot: string, type: string | null = null): SlotRow => {
  const found = slotRowOf('poe2', { slot, baseType: null, tags: [], type });
  if (!found.ok) {
    throw new Error(found.refusal.reason);
  }
  return found.row;
};

const line = (n: number, more: Partial<LineGain> = {}): LineGain => ({
  ...{
    id: `explicit.stat_${String(1000 + n)}`,
    text: `line ${String(n)}`,
    value: 30,
    gain: 0.1,
    understood: true,
  },
  ...more,
});
const many = Array.from({ length: 50 }, (_, i) => line(i));

/** An engine with these lines, 20 a page, that remembers what it was asked. */
const bench = (lines: readonly LineGain[], skipped: readonly string[] = []) => {
  const asked: WeighPage[] = [];
  const run = new AbortController();
  let before: ((nth: number) => Refusal | null) | null = null;
  const { weightsOf } = createWeights({
    ask: async (_, page, { signal }): Promise<Result<WeighedPage, Refusal>> => {
      asked.push(page);
      const error = before?.(asked.length) ?? null;
      await Promise.resolve();
      signal.throwIfAborted();
      if (error !== null) {
        return { ok: false, error };
      }
      const { after } = page;
      const left = lines.filter(({ id }) => after === undefined || id > after);
      const shown = left.slice(0, PAGE);
      const last = left.length > PAGE ? (shown.at(-1)?.id ?? null) : null;
      return { ok: true, value: { base: 'Gold Ring', lines: shown, skipped, last } };
    },
  });
  const ask = async (more: Partial<WeightsAsk> = {}) =>
    weightsOf({
      ...{ build: buildOf('poe2'), state: STATE, row: rowOf('Ring 1'), worn: 'Gold Ring' },
      signal: run.signal,
      ...more,
    });
  return {
    asked,
    run,
    ask,
    /** Runs at each request. What it gives back is the engine's refusal. */
    beforeEach: (hook: (nth: number) => Refusal | null) => {
      before = hook;
    },
    weigh: async (more: Partial<WeightsAsk> = {}) => {
      const answer = await ask(more);
      if (!answer.ok) {
        throw new Error(answer.error.message);
      }
      return answer.value;
    },
  };
};

describe('time that ends while a slot is weighed', () => {
  it('sends no search and the repeat measures the lines left', async () => {
    const t = bench(many);
    t.beforeEach((nth) => {
      if (nth === 3) {
        t.run.abort(new RunEnd('out-of-time'));
      }
      return null;
    });

    const cut = await t.weigh();
    // `complete: false` is no part of a plan, so no query can be built from it.
    expect(cut).toMatchObject({ complete: false, base: 'Gold Ring', after: many[39]?.id });
    expect(cut.lines).toHaveLength(40);

    const whole = await t.weigh({ signal: new AbortController().signal });
    expect(whole.complete).toBe(true);
    expect(whole.lines.map(({ id }) => id)).toEqual(many.map(({ id }) => id));
    // Page 3 was cut off, so it is asked twice. Pages 1 and 2 are not asked again.
    const starts = t.asked.map(({ after }) => after);
    expect(starts).toEqual([undefined, many[19]?.id, many[39]?.id, many[39]?.id]);
  });

  it('before its first line gives an empty list from the start, and asks nothing', async () => {
    const t = bench(many);
    t.run.abort(new RunEnd('cancelled'));

    expect(await t.weigh()).toEqual({
      complete: false,
      base: null,
      lines: [],
      unweighed: [],
      ids: [],
      after: null,
    });
    expect(t.asked).toEqual([]);
  });

  it('does not hide a bug that surfaces at the same moment', async () => {
    const t = bench(many);
    t.beforeEach(() => {
      t.run.abort(new RunEnd('cancelled'));
      throw new Error('a bug');
    });

    await expect(t.weigh()).rejects.toThrow('a bug');
  });
});

describe('a weight', () => {
  it('is the gain by the value at 3 significant digits', async () => {
    const t = bench([line(1, { value: 37, gain: 0.0123456 }), line(2, { value: -8, gain: 0.5 })]);

    const { lines } = await t.weigh();

    expect(lines.map(({ weight }) => weight)).toEqual([0.000334, -0.0625]);
  });

  it('of a line PoB does not read whole says nothing, so the line is named with a weight or without', async () => {
    const unread = line(1, { gain: 0, understood: false });
    const partly = line(2, { understood: false });
    const t = bench([unread, partly, line(3)]);

    const { lines, unweighed } = await t.weigh();

    expect(lines.map(({ id }) => id)).toEqual([partly.id, line(3).id]);
    expect(unweighed.map(({ id }) => id)).toEqual([unread.id, partly.id]);
  });

  it('is none for a gain of 0 or less, and a line nothing can be said of is named', async () => {
    const gains = [0, -0.2, Number.NaN].map((gain, i) => line(i, { gain }));
    const t = bench([...gains, line(7, { value: 0 }), line(8, { value: 0, gain: 0 })]);

    const unweighed = [line(2), line(7)].map(({ id, text }) => ({ id, text }));
    // Every line walked is known, with a gain or not.
    const ids = [0, 1, 2, 7, 8].map((n) => line(n).id);
    expect(await t.weigh()).toEqual({
      ...{ complete: true, base: 'Gold Ring', lines: [], unweighed, ids },
    });
  });
});

describe('a line the engine does not weigh', () => {
  it('is still known as one an item of the kind can have', async () => {
    const t = bench([line(1)], ['explicit.stat_1468606528']);

    expect((await t.weigh()).ids).toEqual([line(1).id, 'explicit.stat_1468606528']);
  });
});

describe('the request', () => {
  it('names the worn base and the outputs behind the default score', async () => {
    const t = bench([line(1)]);
    await t.weigh();

    const by = [
      { output: 'CombinedDPS', weight: 1 },
      { output: 'TotalEHP', weight: 0.5 },
    ];
    expect(t.asked).toEqual([{ slot: 'Ring 1', category: 'Ring', on: { base: 'Gold Ring' }, by }]);
  });

  it('turns a stat round that is better when lower', async () => {
    const t = bench([line(1)]);
    const outputs = new Map([...STATE.outputs, ['ManaCost', 20]]);
    await t.weigh({ by: [{ stat: 'ManaCost', weight: 2 }], state: { ...STATE, outputs } });

    expect(t.asked[0]?.by).toEqual([{ output: 'ManaCost', weight: -2 }]);
  });

  it('for an empty slot names the types, and apart from them what another row searches for', async () => {
    const t = bench([line(1)]);
    const row = rowOf('Weapon 2', 'Tower Shield');
    await t.weigh({ row, worn: null });

    const on = t.asked[0]?.on;
    const apart = on !== undefined && 'apart' in on ? on.apart : [];
    expect(on).toMatchObject({ types: row.types });
    expect(apart).toContain('Jewel: Timeless');
    expect(apart).not.toContain('Tower Shield');
  });
});

describe('the memory', () => {
  it('asks nothing for the same build, slot, base and score, and anew for another', async () => {
    const t = bench([line(1)]);
    await t.weigh();
    await t.weigh();
    expect(t.asked).toHaveLength(1);

    await t.weigh({ by: 'TotalEHP' });
    await t.weigh({ worn: 'Iron Ring' });
    await t.weigh({ build: { ...buildOf('poe2'), id: 'bffffffffffff' } });
    expect(t.asked).toHaveLength(4);
  });

  it('drops the longest unused past 50 sets', async () => {
    const t = bench([line(1)]);
    for (const i of Array.from({ length: 50 }).keys()) {
      await t.weigh({ worn: `base ${String(i)}` });
    }
    await t.weigh({ worn: 'base 0' });
    await t.weigh({ worn: 'one more' });
    expect(t.asked).toHaveLength(51);

    await t.weigh({ worn: 'base 0' });
    expect(t.asked).toHaveLength(51);
    await t.weigh({ worn: 'base 1' });
    expect(t.asked).toHaveLength(52);
  });
});

describe('a refusal', () => {
  it('of the engine is the answer, and the lines before it are kept', async () => {
    const t = bench(many);
    const refusal = { code: 'engine-died', message: 'PoB died' } as const;
    t.beforeEach((nth) => (nth === 2 ? refusal : null));

    expect(await t.ask()).toEqual({ ok: false, error: refusal });
    expect((await t.weigh()).lines).toHaveLength(50);
    const starts = t.asked.map(({ after }) => after);
    expect(starts).toEqual([undefined, many[19]?.id, many[19]?.id, many[39]?.id]);
  });

  it('of a score this build cannot give comes before any request', async () => {
    const t = bench(many);

    expect(await t.ask({ by: 'NoSuchOutput' })).toMatchObject({
      ok: false,
      error: { code: 'bad-arguments' },
    });
    expect(t.asked).toEqual([]);
  });
});
