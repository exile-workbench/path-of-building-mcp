// @layer unit. What a set may not take away from a build: the resistances at their cap, the floors of the caller, what a row calls broken.
import { describe, expect, it } from 'vitest';
import type { Measurement, PobValue } from '../../engine/protocol.ts';
import { NO_NUMBERS } from '../../measure/no-numbers.ts';
import type { Column, Loss, MeasuredRow } from '../../measure/row.ts';
import { valueOf } from '../../answers/value.ts';
import { wearing } from '../slot.testkit.ts';
import { scoreFloors, setRules, squireHolds, type Hold } from './rules.ts';

/** Fire at its cap with 10 to spare, cold 5 under it, 3 Spirit and 20 Strength to spare. */
const NOW = {
  ...{ FireResist: 75, FireResistTotal: 85, MissingFireResist: 0 },
  ...{ ColdResist: 70, ColdResistTotal: 70, MissingColdResist: 5 },
  ...{ LightningResist: 75, LightningResistTotal: 75, MissingLightningResist: 0 },
  ...{ ChaosResist: 0, ChaosResistTotal: 0, MissingChaosResist: 75, ChaosInoculation: true },
  ...{ SpiritUnreserved: 3, Str: 100, ReqStr: 80, Life: 2000 },
} as const satisfies Readonly<Record<string, PobValue>>;

const baseOf = (): Measurement => ({
  ...wearing([]),
  outputs: new Map(Object.entries(NOW)),
});

const row = (after: Partial<Record<keyof typeof NOW, number>>, losses: readonly Loss[] = []) =>
  ({
    ...{ ...NO_NUMBERS, name: 'a set', changes: [], marks: [], losses },
    ...{ status: 'measured', reason: null, score: 0.1 },
    moved: Object.entries(after).map(([name, to]) => ({
      ...{ name, from: valueOf(baseOf().outputs.get(name)), to: valueOf(to) },
    })),
  }) satisfies MeasuredRow;

const rules = (hold: readonly Hold[] = [], more: { readonly later?: true } = {}) =>
  setRules({ base: baseOf(), hold, later: more.later === true });

const textsOf = (each: MeasuredRow, of = rules()): readonly string[] =>
  of.brokenBy(each).map(({ text }) => text);

const loss = (kind: 'cap' | 'requirement' | 'cost' | 'immunity', what: string): Loss => ({
  ...{ breaks: true, kind, what, from: null, to: null },
});

describe('what a set may not take away', () => {
  it('is a resistance at its cap now, and not one that is under it already', () => {
    expect(rules().capped).toEqual(['Fire', 'Lightning']);
    expect(textsOf(row({ FireResist: 71, MissingFireResist: 4 }))).toEqual([
      'Fire resistance 4% under its cap',
    ]);
    const cold = loss('cap', 'Cold resistance (%), its cap is 75');
    expect(textsOf(row({ ColdResist: 60, MissingColdResist: 15 }, [cold]))).toEqual([]);
  });

  it('is a floor of the caller, that of an output Path of Building does not compute too', () => {
    const held = rules([
      { stat: 'Life', least: 1900 },
      { stat: 'Ward', least: 1 },
    ]);

    expect(textsOf(row({ Life: 1899 }), held)).toEqual([
      'Life is 1,899, it has to be at least 1,900',
      'Ward is not computed, it has to be at least 1',
    ]);
    expect(textsOf(row({ Life: 1900 }), rules([{ stat: 'Life', least: 1900 }]))).toEqual([]);
  });

  it('is a resistance of the Squire at the cap of a monster', () => {
    const outputs = new Map([
      ...baseOf().outputs,
      ...Object.entries({ 'Squire.FireResist': 75, 'Squire.ColdResist': 74 }),
    ]);

    expect(squireHolds({ ...baseOf(), outputs })).toEqual([
      { stat: 'Squire.FireResist', least: 75 },
    ]);
    expect(squireHolds(baseOf())).toEqual([]);
  });

  it('is what a row calls broken, a need of the wearer only when it is not for later', () => {
    const broken = row({}, [
      loss('requirement', 'cannot be worn now: Belt'),
      loss('cost', 'Spirit'),
    ]);

    expect(textsOf(broken)).toEqual(['cannot be worn now: Belt', 'Spirit']);
    expect(textsOf(broken, rules([], { later: true }))).toEqual(['Spirit']);
    const missing = [{ what: 'level', need: 80, have: 70 }] as const;
    expect(textsOf({ ...row({}), wearable: { ok: false, missing } })).toEqual([
      'an item of it cannot be worn now',
    ]);
  });
});

describe('a cap that was raised', () => {
  it('is no loss while the resistance itself did not fall', () => {
    expect(textsOf(row({ FireResist: 77, MissingFireResist: 1 }))).toEqual([]);
    expect(textsOf(row({ MissingFireResist: 3 }))).toEqual([]);
    expect(textsOf(row({ FireResist: 74, MissingFireResist: 4 }))).toEqual([
      'Fire resistance 4% under its cap',
    ]);
  });
});

const moved = (name: string, from: number, to: number) => ({
  ...{ name, from: valueOf(from), to: valueOf(to) },
});

describe('the floors of a score', () => {
  it('are 99% of each figure it counts and of both hit pools, but for those the caller gave a floor', () => {
    const column = (stat: string, weight: number, value: number): Column => ({
      ...{ stat, weight, label: stat, from: valueOf(value), to: valueOf(value) },
      ...{ relative: 0, baseIsZero: false },
    });
    const columns = [
      column('CombinedDPS', 1, 1000),
      column('TotalEHP', 0.5, 200),
      column('Mana', 1, 0),
      column('Life', 0, 9),
    ];

    const has = { CombinedDPS: 1000, TotalEHP: 200, 'Squire.TotalEHP': 5000, Life: 9, Mana: 0 };
    const floors = (hold: readonly Hold[]) =>
      scoreFloors({ columns }, { outputs: new Map(Object.entries(has)), hold });

    expect(floors([])).toEqual([
      { stat: 'CombinedDPS', least: 990 },
      { stat: 'TotalEHP', least: 198 },
      { stat: 'Squire.TotalEHP', least: 4950 },
    ]);
    const asked = ['CombinedDPS', 'Squire.TotalEHP'].map((stat) => ({ stat, least: 1 }));
    expect(floors(asked)).toEqual([{ stat: 'TotalEHP', least: 198 }]);
  });

  it('hold an endless hit pool, which a set can end', () => {
    const base = { ...baseOf(), outputs: new Map([...baseOf().outputs, ['TotalEHP', Infinity]]) };
    const hold = scoreFloors({ columns: [] }, { outputs: base.outputs, hold: [] });
    const held = setRules({ base, hold, later: false });
    const ended = { ...row({}), moved: [moved('TotalEHP', Infinity, 1e6)] };

    expect(hold).toEqual([{ stat: 'TotalEHP', least: Infinity }]);
    expect(held.brokenBy(row({}))).toEqual([]);
    expect(held.marginsOf(row({})).every((margin) => margin >= 0)).toBe(true);
    expect(textsOf(ended, held)).toEqual(['TotalEHP is 1,000,000, it has to be at least ∞']);
  });
});

describe('what a broken thing is known by', () => {
  it('is the same whatever it costs now', () => {
    const known = (what: string) =>
      rules()
        .brokenBy(row({}, [loss('cost', what)]))
        .map((each) => each.what);
    const cost = (mana: number) =>
      `not enough unreserved mana to pay for Flameblast (the main skill, which costs ${String(mana)}), Blink`;

    expect(known(cost(40))).toEqual(known(cost(1052)));
    expect(known('not enough Strength for Belt, which asks for 80')).toEqual(
      known('not enough Strength for Belt, which asks for 95'),
    );
    expect(known('cannot be worn now: Ring (Squire Weapon 1)')).not.toEqual(
      known('cannot be worn now: Ring (Squire Weapon 2)'),
    );
  });
});

describe('the margins', () => {
  it('count what breaks and has no size of its own, so that the search goes round it', () => {
    const lost = [loss('immunity', 'Immunity to Freeze'), loss('cost', 'mana')];

    expect(rules().marginsOf(row({})).at(-1)).toBe(0);
    expect(rules().marginsOf(row({}, lost)).at(-1)).toBe(-2);
  });

  it('leave out what the wearer needs when it is for later', () => {
    const [now, later] = [rules(), rules([], { later: true })].map((of) =>
      of.marginsOf(row({ ReqStr: 110 }, [loss('requirement', 'cannot be worn now: Belt')])),
    );

    expect(now).toEqual([10, 0, 3, -10, -1]);
    expect(later).toEqual([10, 0, 3, 0]);
  });

  it('count what stands past the cap, Spirit, the attributes over their need and the floors', () => {
    const held = rules([{ stat: 'Life', least: 1500 }]);

    expect(held.marginsOf(row({}))).toEqual([10, 0, 3, 20, 500, 0]);
    expect(
      held.marginsOf(row({ FireResistTotal: 60, SpiritUnreserved: -2, ReqStr: 110, Life: 1000 })),
    ).toEqual([-15, 0, -2, -10, -500, 0]);
  });
});
