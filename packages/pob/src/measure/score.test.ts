// @layer unit. What "better" weighs, on made numbers whose sums are done by hand, with the facts of corpus builds.
import { bundleReader } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import { ordinal } from '../builds/build-id.ts';
import type { BuildFacts, Measurement, PobValue } from '../engine/protocol.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { BETTER_WHEN_LOWER, isBetterWhenLower } from './better-when-lower.ts';
import { BySchema, rulerOf, squireRulers } from './score.ts';
import type { By } from './score.ts';

const FACTS = corpusState('p2-flameblast').facts;

const state = (
  outputs: Readonly<Record<string, PobValue>>,
  skill: BuildFacts['mainSkill'] = FACTS.mainSkill,
): Measurement => ({
  outputs: new Map(Object.entries(outputs)),
  facts: { ...FACTS, mainSkill: skill },
});

const BASE = state({
  CombinedDPS: 1000,
  TotalDPS: 1000,
  TotalEHP: 20_000,
  FullDPS: 0,
  Life: 500,
  FireTakenHit: 200,
  ColdResist: -50,
  Ward: 0,
  ChaosMaximumHitTaken: Infinity,
  PhysicalMaximumHitTaken: 4000,
  ChaosInoculation: true,
});

type Moves = Readonly<Record<string, PobValue>>;
const moved = (moves: Moves): Measurement => ({
  ...BASE,
  outputs: new Map([...BASE.outputs, ...Object.entries(moves)]),
});

const scoreOf = (by: By | undefined, moves: Moves): unknown => {
  const ruler = rulerOf('poe2', BASE, by);
  return ruler.ok ? ruler.value.weigh(moved(moves)).score : ruler.error;
};

describe('the score', () => {
  it('weighs relative changes, turns a lower-is-better stat and names a zero base', () => {
    const both = { CombinedDPS: 1100, TotalEHP: 18_000 };
    expect(scoreOf(undefined, both)).toBeCloseTo(0.1 - 0.5 * 0.1, 12);
    expect(scoreOf('damage', both)).toBeCloseTo(0.1, 12);
    expect(scoreOf('Life', { ...both, Life: 600 })).toBeCloseTo(0.2, 12);
    const weighted = [
      { stat: 'Life', weight: 3 },
      { stat: 'TotalEHP', weight: 1 },
    ];
    expect(scoreOf(weighted, { ...both, Life: 600 })).toBeCloseTo(0.6 - 0.1, 12);
    expect(scoreOf('FireTakenHit', { FireTakenHit: 150 })).toBeCloseTo(0.25, 12);

    const ruler = rulerOf('poe2', BASE, [
      { stat: 'Life', weight: 1 },
      { stat: 'Ward', weight: 2 },
      { stat: 'ChaosMaximumHitTaken', weight: 1 },
    ]);
    const found = ruler.ok ? ruler.value : null;
    expect(found?.stats).toEqual([{ stat: 'Life', label: 'Life', weight: 1, lessIsBetter: false }]);
    expect(found?.leftOut.map(({ stat, reason }) => [stat, reason])).toEqual([
      ['Ward', 'its base is 0'],
      ['ChaosMaximumHitTaken', 'its base is infinite'],
    ]);
    const row = found?.weigh(moved({ Life: 550, Ward: 300, ChaosMaximumHitTaken: 10 }));
    expect(row?.score).toBeCloseTo(0.1, 12);
    expect(row?.columns).toMatchObject([
      { stat: 'CombinedDPS', weight: 0, relative: 0, baseIsZero: false },
      { stat: 'TotalEHP', label: 'Effective hit pool', weight: 0, relative: 0 },
      { stat: 'Life', weight: 1, baseIsZero: false },
      { stat: 'Ward', weight: 2, relative: null, baseIsZero: true },
      { stat: 'ChaosMaximumHitTaken', weight: 1, relative: null, baseIsZero: false },
    ]);
  });

  it('counts the gain of a hit pool up to its double by default, and whole where the caller named it', () => {
    const five = { CombinedDPS: 700, TotalEHP: 100_000 };
    expect(scoreOf(undefined, five)).toBeCloseTo(-0.3 + 0.5, 12);
    expect(scoreOf(undefined, { TotalEHP: Infinity })).toBeCloseTo(0.5, 12);
    expect(scoreOf(undefined, { TotalEHP: 0 })).toBeCloseTo(-0.5, 12);
    const named = [
      { stat: 'damage', weight: 1 },
      { stat: 'TotalEHP', weight: 0.5 },
    ];
    expect(scoreOf(named, five)).toBeCloseTo(-0.3 + 2, 12);
    const ruler = rulerOf('poe2', BASE);
    expect(ruler).toMatchObject({
      value: { stats: [{ stat: 'damage' }, { stat: 'TotalEHP', gainAtMost: 1 }] },
    });
    // The column tells the whole of it.
    expect(ruler.ok ? ruler.value.weigh(moved(five)).columns[1]?.relative : null).toBe(4);
  });

  it('follows a negative base up and down', () => {
    expect(scoreOf('ColdResist', { ColdResist: -25 })).toBeCloseTo(0.5, 12);
    expect(scoreOf('ColdResist', { ColdResist: -100 })).toBeCloseTo(-1, 12);
    expect(scoreOf('ColdResist', { ColdResist: 25 })).toBeCloseTo(1.5, 12);
  });

  it('is infinite for a stat that became infinite, and none where two of them pull apart', () => {
    expect(scoreOf('PhysicalMaximumHitTaken', { PhysicalMaximumHitTaken: Infinity })).toBe(
      'infinite',
    );
    const less = [{ stat: 'PhysicalMaximumHitTaken', weight: -1 }];
    expect(scoreOf(less, { PhysicalMaximumHitTaken: Infinity })).toBe('minus infinite');
    const apart = [...less, { stat: 'Life', weight: 1 }];
    expect(scoreOf(apart, { PhysicalMaximumHitTaken: Infinity, Life: Infinity })).toBeNull();
  });

  it('is none for a row that lost one of the stats, never the rest of the sum', () => {
    expect(scoreOf(undefined, { CombinedDPS: Number.NaN, TotalEHP: 40_000 })).toBeNull();
  });

  it('takes one stat asked twice as one column with the sum of its weights', () => {
    const twice = [
      { stat: 'damage', weight: 1 },
      { stat: 'CombinedDPS', weight: 2 },
    ];
    const ruler = rulerOf('poe2', BASE, twice);
    expect(ruler).toMatchObject({ value: { stats: [{ stat: 'damage', weight: 3 }] } });
    expect(scoreOf(twice, { CombinedDPS: 1100 })).toBeCloseTo(0.3, 12);
  });
});

describe('the word damage', () => {
  const columnOf = (before: Measurement, after: Measurement): unknown => {
    const ruler = rulerOf('poe1', before, 'damage');
    const row = ruler.ok ? ruler.value.weigh(after) : null;
    return { ...row?.columns[0], score: row?.score };
  };

  it('is the minion’s figure for a minion skill', () => {
    const skill = mainSkill('Raise Spectre', { minion: 'Wraith' });
    const before = state({ CombinedDPS: 0, 'Minion.CombinedDPS': 400, TotalEHP: 10 }, skill);
    const after = state({ CombinedDPS: 0, 'Minion.CombinedDPS': 500, TotalEHP: 10 }, skill);
    expect(columnOf(before, after)).toMatchObject({
      stat: 'Minion.CombinedDPS',
      label: 'Raise Spectre by one Wraith, everything the skill does per second',
      relative: 0.25,
      score: 0.25,
    });
  });

  it('is the damage of one use for a skill PoB shows as an average, and does not compare with a rate', () => {
    const trap = mainSkill('Trap', { showsAverage: true });
    const before = state({ CombinedDPS: 400, TotalEHP: 10 }, trap);
    expect(columnOf(before, state({ CombinedDPS: 600, TotalEHP: 10 }, trap))).toMatchObject({
      label: 'Trap, damage of one use',
      score: 0.5,
    });
    const rate = state({ CombinedDPS: 900, TotalEHP: 10 }, mainSkill('Arc'));
    expect(columnOf(before, rate)).toMatchObject({
      label: 'Trap, damage of one use, now Arc, everything the skill does per second',
      relative: null,
      score: null,
    });
    const other = state({ CombinedDPS: 450, TotalEHP: 10 }, mainSkill('Spark'));
    expect(columnOf(rate, other)).toMatchObject({ relative: -0.5, score: -0.5 });
  });

  it('is PoB’s answer for the main skill of each side, both named', () => {
    const minions = mainSkill('Raise Spectre', { minion: 'Wraith' });
    const before = state(
      { CombinedDPS: 0, TotalDPS: 0, 'Minion.CombinedDPS': 400, TotalEHP: 10 },
      minions,
    );
    // The old skill's minion still has its number: it is no part of the new skill's answer.
    const after = state(
      { CombinedDPS: 600, TotalDPS: 500, 'Minion.CombinedDPS': 400, TotalEHP: 10 },
      mainSkill('Arc'),
    );
    expect(columnOf(before, after)).toMatchObject({
      label:
        'Raise Spectre by one Wraith, everything the skill does per second, now Arc, everything the skill does per second',
      from: { value: 400 },
      to: { value: 600 },
      ...{ relative: 0.5, score: 0.5 },
    });
  });

  it('asked by the name of another damage output names the skill of each side as well', () => {
    const arc = state({ CombinedDPS: 900, TotalDPS: 800, TotalEHP: 10 }, mainSkill('Arc'));
    const hits = (skill: string): unknown => {
      const ruler = rulerOf('poe1', arc, 'TotalDPS');
      const to = state({ CombinedDPS: 900, TotalDPS: 1000, TotalEHP: 10 }, mainSkill(skill));
      return ruler.ok ? ruler.value.weigh(to).columns[2] : ruler.error;
    };
    expect(hits('Arc')).toMatchObject({ label: 'Arc, hit damage per second', relative: 0.25 });
    expect(hits('Spark')).toMatchObject({
      label: 'Arc, hit damage per second, now Spark, hit damage per second',
      relative: 0.25,
    });
  });

  it('has no base on a build with no skill: the pool ranks alone, and damage alone is refused', () => {
    const none = state({ TotalEHP: 100, Life: 50 }, null);
    const ruler = rulerOf('poe2', none);
    expect(ruler).toMatchObject({
      value: {
        stats: [{ stat: 'TotalEHP', weight: 0.5 }],
        leftOut: [{ stat: 'damage', reason: 'no main skill is set in this build' }],
      },
    });
    expect(rulerOf('poe2', none, 'damage')).toEqual({
      ok: false,
      error: {
        code: 'bad-arguments',
        message:
          'No stat of `by` can be compared on this build, nothing was ranked. damage: no main skill is set in this build.',
        hint: 'this build has for example Life, TotalEHP',
      },
    });
  });
});

describe('a ruler that cannot be made', () => {
  it('is refused with the closest names, or the stats this build has', () => {
    expect(scoreOf('Lief', {})).toMatchObject({
      code: 'bad-arguments',
      message: '"Lief" in `by` is no number of this build, nothing was ranked.',
      hint: 'the closest ones: Life, Ward, FullDPS',
    });
    expect(scoreOf('ChaosInoculation', {})).toMatchObject({ code: 'bad-arguments' });
    expect(scoreOf('FullDPS', {})).toMatchObject({
      message:
        'No stat of `by` can be compared on this build, nothing was ranked. FullDPS: its base is 0.',
    });
    expect(scoreOf([{ stat: 'Life', weight: 0 }], {})).toMatchObject({
      message:
        'No stat of `by` can be compared on this build, nothing was ranked. Every weight is 0.',
    });
  });
});

describe('the words of by', () => {
  it('are one stat or a weighted list', () => {
    const fits = (by: unknown): boolean => BySchema.safeParse(by).success;
    expect([fits('damage'), fits([{ stat: 'Life', weight: -2 }])]).toEqual([true, true]);
    expect([fits([]), fits(''), fits({ stat: 'Life' }), fits([{ stat: 'Life' }])]).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('the stats that are better when lower', () => {
  it('are exactly those PoB turns in its table or marks in its sidebar, over both games', () => {
    const found = ['pob1', 'pob2'].flatMap((vendor) => {
      const modules = new URL(`../../../../vendor/${vendor}/src/Modules/`, import.meta.url);
      const read = bundleReader(modules);
      const textOf = (file: string): string => new TextDecoder().decode(read(file));
      const names = (text: string, row: RegExp): readonly string[] =>
        [...text.matchAll(row)].map(([, stat]) => stat ?? '');
      const turned = names(textOf('Data.lua'), /\{ stat="(\w+)"[^\n]*return -value end/gu);
      const sidebar = textOf('BuildDisplayStats.lua');
      const marked = names(sidebar, /\{ stat = "(\w+)"[^\n]*lowerIsBetter = true/gu);
      // No mark stands in a row this pattern does not read.
      expect(marked).toHaveLength(sidebar.split('lowerIsBetter = true').length - 1);
      expect([turned.length, marked.length > 20]).toEqual([5, true]);
      return [...turned, ...marked];
    });
    expect([...new Set(found)].toSorted(ordinal)).toEqual(BETTER_WHEN_LOWER.toSorted(ordinal));
  });
  it('count for a minion too', () => {
    expect(isBetterWhenLower('Minion.ManaCost')).toBe(true);
    expect(isBetterWhenLower('Minion.Life')).toBe(false);
  });
});

describe('a change of what the Squire wears', () => {
  const HIS = { 'Squire.CombinedDPS': 2000, 'Squire.TotalEHP': 100 } as const;
  const withHim = (
    outputs: Moves,
    squire: NonNullable<BuildFacts['squire']> = HIS_FACTS,
  ): Measurement => {
    const made = moved(outputs);
    return { ...made, facts: { ...made.facts, squire } };
  };
  const mace = { kind: 'empty', slot: 'Squire Weapon 1' } as const;
  const ring = { kind: 'empty', slot: 'Ring 1' } as const;
  const now = { 'Squire.CombinedDPS': 0, 'Squire.TotalEHP': 90, CombinedDPS: 900 } as const;

  it('is scored by his damage and his pool, beside the numbers of the character', () => {
    const { columns, score } =
      squireRulers('poe2', withHim(HIS))([mace])?.weigh(withHim({ ...HIS, ...now })) ?? {};
    expect(score).toBeCloseTo(-1 - 0.5 * 0.1, 12);
    expect(columns?.map(({ stat, weight }) => [stat, weight])).toEqual([
      ['Squire.CombinedDPS', 1],
      ['Squire.TotalEHP', 0.5],
      ['CombinedDPS', 0],
      ['TotalEHP', 0],
    ]);
  });

  it('is scored by the numbers of both when it changes the character too', () => {
    const both = squireRulers('poe2', withHim(HIS))([mace, ring]);
    expect(both?.weigh(withHim({ ...HIS, ...now })).score).toBeCloseTo(-1 - 0.05 - 0.1, 12);
  });

  it('has no score where he had no gear before, and is no matter of his without him', () => {
    const bare = { ...HIS_FACTS, itemSet: null };
    const first = squireRulers('poe2', withHim({}, bare))([mace]);
    expect(first?.weigh(withHim(HIS)).score).toBeNull();
    expect(squireRulers('poe2', withHim(HIS))([ring])).toBeNull();
    expect(squireRulers('poe2', BASE)([mace])).toBeNull();
  });
});
