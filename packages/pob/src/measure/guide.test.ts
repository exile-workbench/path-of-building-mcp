// @layer unit. S41 R37, AC54: the guide's own item beside the ones that are tried, through the real `measure` over an engine the test plays.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { notesWith } from '../compare/compare.testkit.ts';
import type { EngineAnswer } from '../engine/protocol.ts';
import { createGuide, guideLines, slotsToBuy } from './guide.ts';
import type { GuideRows } from './guide.ts';
import { createMeasure } from './measure.ts';
import type { Candidate, Measure } from './measure.ts';
import { nothingTold } from './measure.testkit.ts';
import { changeText, countsOf, tableRows } from './order.ts';

const STATE = corpusState('p2-flameblast');
const DAMAGE = Number(STATE.outputs.get('CombinedDPS'));

const ring = (name: string, text: string): Candidate => ({
  name,
  changes: [{ kind: 'item', slot: 'Ring 1', text, carry: [] }],
  marks: [],
});

/** An item's text says what share of the damage the build has with it, 'dies' that PoB dies on it. */
const measure: Measure = createMeasure({
  ask: async (_, { changes }): Promise<EngineAnswer | Died> => {
    const [change] = changes;
    const text = change?.kind === 'item' ? change.text : '1';
    const outputs = new Map(STATE.outputs).set('CombinedDPS', DAMAGE * Number(text));
    return Promise.resolve(
      text === 'dies'
        ? { ok: false, code: 'engine-died', message: 'twice', printed: [] }
        : { ok: true, value: { base: STATE, after: { ...STATE, outputs }, notes: notesWith() } },
    );
  },
  differing: (a, b) => [...a.keys()].filter((name) => !Object.is(a.get(name), b.get(name))),
  prepare: ({ facts }, changes) => ({
    changes,
    assumed: facts === STATE.facts ? [] : ['another base'],
  }),
  describe: nothingTold,
});
type Died = Extract<Awaited<ReturnType<Parameters<typeof createMeasure>[0]['ask']>>, { ok: false }>;

const build = buildOf('poe2');
const offered = [ring('mine', '1.1'), ring('yours', '1.2')] as const;

/** The whole way of a command: the plan, the measurement, the lines that stand first and the table. */
const answerWith = async (
  source: GuideRows | null,
  skip?: string,
): Promise<{ readonly first: readonly string[]; readonly table: readonly string[] }> => {
  const guide = createGuide();
  if (source !== null) {
    guide.registerGuide(source);
  }
  const asked = { build, slots: ['Ring 1'], ...(skip === undefined ? {} : { skip }) };
  const plan = await guide.planOf(asked);
  if (!plan.ok) {
    return { first: [`${plan.error.code}: ${plan.error.message}`], table: [] };
  }
  const signal = new AbortController().signal;
  const list = await measure({
    build,
    options: [],
    candidates: offered,
    guide: plan.value.candidates,
    signal,
  });
  if (!list.ok) {
    throw new Error(list.error.message);
  }
  const { rows, guide: beside, ruler } = list.value;
  expect(countsOf(rows, 2)).toMatchObject({ offered: 2, measured: 2, notShown: 0 });
  const shown = beside.map(
    ({ name, score }) => `${name}: ${score === null ? 'none' : changeText(score)}`,
  );
  return {
    first: [...guideLines(plan.value, beside), ...shown],
    table: tableRows(rows, { ruler, show: 20 }),
  };
};

const has =
  (...texts: readonly string[]): GuideRows =>
  async () =>
    Promise.resolve({ ok: true, value: texts.map((text) => ring('guide', text)) });

describe("the guide's row", () => {
  it('stands outside the counts, or its reason stands first', async () => {
    const without = await answerWith(null);
    expect(without.first).toEqual([]);
    expect(without.table[0]).toMatch(/^Offered 2: measured 2, /u);

    const two = await answerWith(has('1.5', '1.25'));
    expect(two).toEqual({ first: ['guide: +50%', 'guide: +25%'], table: without.table });

    const dead = await answerWith(has('dies'));
    expect(dead).toEqual({
      first: ["The guide's item was not measured: PoB died", 'guide: none'],
      table: without.table,
    });

    const none = await answerWith(async () =>
      Promise.resolve({ ok: false, error: 'the guide has nothing in Ring 1 at stage Endgame' }),
    );
    expect(none).toEqual({
      first: ["The guide's row is missing: the guide has nothing in Ring 1 at stage Endgame"],
      table: without.table,
    });

    const skipped = await answerWith(has('1.5'), ' he wants\nhis own ');
    expect(skipped).toEqual({
      first: ["The guide's item was left out by the caller: he wants his own"],
      table: without.table,
    });

    const refusal =
      'bad-arguments: `skip_guide` is empty: it takes the reason in words. Nothing was measured.';
    expect((await answerWith(has('1.5'), ' \n ')).first).toEqual([refusal]);
    expect((await answerWith(null, '')).first).toEqual([refusal]);
  });

  it('says a reason that holds for every slot once', async () => {
    const guide = createGuide();
    guide.registerGuide(async (_, slot) =>
      Promise.resolve({ ok: false, error: slot === 'Belt' ? 'no Belt' : 'no guide is set' }),
    );
    expect(await guide.planOf({ build, slots: ['Ring 1', 'Belt', 'Ring 2'] })).toMatchObject({
      value: {
        first: [
          "The guide's row is missing: no guide is set",
          "The guide's row is missing: no Belt",
        ],
      },
    });
  });

  it('is asked for the slots of items that come by text or by a handle alone', async () => {
    expect(
      slotsToBuy([
        { kind: 'item', slot: 'Ring 1', text: 'a ring' },
        { kind: 'item', slot: 'Ring 1', id: 'L0123456789' },
        { kind: 'item', slot: 'Belt', id: 'L0123456789' },
        { kind: 'item', slot: 'Helmet', id: 'i0123456789ab' },
        { kind: 'empty', slot: 'Gloves' },
      ]),
    ).toEqual(['Ring 1', 'Belt']);

    const guide = createGuide();
    const asked: string[] = [];
    guide.registerGuide(async (_, slot) => {
      asked.push(slot);
      return Promise.resolve({ ok: true, value: [] });
    });
    expect(await guide.planOf({ build, slots: [], skip: 'a reason' })).toEqual({
      ok: true,
      value: { candidates: [], first: [] },
    });
    await guide.planOf({ build, slots: ['Ring 1', 'Belt'] });
    expect(asked).toEqual(['Ring 1', 'Belt']);
    expect(() => {
      guide.registerGuide(has());
    }).toThrow('registered already');
  });
});
