// @layer unit. The table of measured rows, weighed by the real ruler.
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import type { Measurement, PobValue } from '../engine/protocol.ts';
import { changeText, countsOf, orderRows, rulerText, tableRows } from './order.ts';
import type { Loss, MeasuredRow, Row, UnmeasuredRow } from './row.ts';
import { RowSchema } from './row.ts';
import { rulerOf } from './score.ts';
import type { Ruler } from './score.ts';

const state = (outputs: Readonly<Record<string, PobValue>>): Measurement => ({
  outputs: new Map(Object.entries(outputs)),
  facts: { ...corpusState('p2-flameblast').facts, mainSkill: mainSkill('Flameblast') },
});

const rulerHere = (): Ruler => {
  const ruler = rulerOf('poe2', state({ CombinedDPS: 1000, TotalEHP: 20_000 }));
  if (!ruler.ok) {
    throw new Error(ruler.error.message);
  }
  return ruler.value;
};

type Given = {
  readonly damage?: PobValue;
  readonly pool?: number;
  readonly losses?: readonly Loss[];
  readonly points?: number;
  readonly status?: 'not-modelled';
  readonly option?: string;
  readonly notRead?: readonly string[];
  /** By another ruler than the table's own. */
  readonly weighed?: ReturnType<Ruler['weigh']>;
};

const rowOf = (name: string, given: Given = {}): MeasuredRow => {
  const { damage = 1000, pool = 20_000, losses = [], points, status, option, notRead = [] } = given;
  const { columns, score } =
    given.weighed ?? rulerHere().weigh(state({ CombinedDPS: damage, TotalEHP: pool }));
  const row = {
    name,
    changes: option === undefined ? [] : [{ kind: 'config', option, value: true } as const],
    ...{ marks: [], reason: null, columns, losses, gains: [], moved: [], wearable: null },
    ...{ carried: [], leftBehind: [], notRead, zero: null, assumed: [] },
    ...(points === undefined
      ? ({ path: null, points: null, pointsSpare: null } as const)
      : { path: [], points, pointsSpare: 0 }),
  };
  return status === undefined
    ? { ...row, status: 'measured', score }
    : { ...row, status, score: null };
};

const lateIn = (name: string, given: Given): Row => ({
  ...rowOf(name, given),
  inStates: [
    {
      ...{ state: 'down', status: 'not-measured', score: null, columns: [], losses: [], gains: [] },
      reason: { code: 'engine-timeout', message: 'over 60 s' },
      ...{ wearable: null, notRead: [], zero: null, assumed: [] },
    },
  ],
});

describe('rows without numbers in another state', () => {
  it('have no rank and stand by their own score', () => {
    const rows = [
      lateIn('a', { damage: 800 }),
      lateIn('b', { damage: 900 }),
      lateIn('c', { damage: 1400 }),
      rowOf('d', { damage: 700 }),
    ];

    expect(orderRows(rows).map(({ row, rank }) => [row.name, rank])).toEqual([
      ...[['d', 1] as const],
      ...['c', 'b', 'a'].map((name) => [name, null] as const),
    ]);
  });
});

const failed = (
  name: string,
  status: UnmeasuredRow['status'],
  reason: UnmeasuredRow['reason'],
): UnmeasuredRow => ({
  ...{ name, status, reason, changes: [], marks: [], score: null, columns: [], losses: [] },
  ...{ gains: [], moved: [], wearable: null, carried: [], leftBehind: [], notRead: [], zero: null },
  ...{ assumed: [], path: null, points: null, pointsSpare: null },
});

const coldCap = {
  ...{ breaks: true, kind: 'cap', what: 'Cold resistance under its cap' },
  ...{ from: { kind: 'computed', value: 70 }, to: { kind: 'computed', value: 0 } },
} as const satisfies Loss;

const ROWS: readonly Row[] = [
  rowOf('Heatproofing', { damage: 1100 }),
  rowOf('heatproofing', { damage: 1100 }),
  // 10.0004 % prints as 10 %: more than its neighbours before rounding, equal as it is read.
  rowOf('Zeal', { damage: 1100.004 }),
  rowOf('Blood Magic', { damage: 3000, losses: [coldCap] }),
  rowOf('Arsonist', { damage: 1200, pool: 18_000 }),
  rowOf('Glancing Blows', { pool: 19_000 }),
  rowOf('Disarmed', { damage: Number.NaN, pool: 30_000 }),
  rowOf('Immune', { damage: Infinity }),
  rowOf('Brutality I', {
    damage: 2000,
    status: 'not-modelled',
    notRead: [
      'Brutality I: Supported Skills Gain 25% of Damage as Extra Physical Damage',
      'New Ring: A nonsense line',
    ],
  }),
  failed('Heatproffing', 'refused', {
    ...{ code: 'unknown-passive', message: 'PoB knows no passive "Heatproffing"' },
    hint: 'Heatproofing',
  }),
  failed('Slow one', 'not-measured', { code: 'engine-timeout', message: 'over 60 s' }),
] as const;

const tableOf = (rows: readonly Row[], show = 20): readonly string[] =>
  tableRows(rows, { ruler: rulerHere(), show });

const DAMAGE = 'Flameblast, everything the skill does per second';

describe('the table', () => {
  it('stands whole as text: clean rows, rows that break something, then what has no rank', () => {
    expect(ROWS.every((row) => RowSchema.safeParse(row).success)).toBe(true);
    expect(tableOf(ROWS)).toEqual([
      'Offered 11: measured 8, refused 1, not modelled 1, not measured 1',
      `The score adds up relative changes: 1 x ${DAMAGE} + 0.5 x Effective hit pool (its gain counts up to +100%)`,
      `1. Immune: score infinite; ${DAMAGE} from 1,000 to infinite (infinite); Effective hit pool from 20,000 to 20,000 (0%)`,
      `2. Arsonist: score +15%; ${DAMAGE} from 1,000 to 1,200 (+20%); Effective hit pool from 20,000 to 18,000 (-10%)`,
      `3. Heatproofing: score +10%, equal; ${DAMAGE} from 1,000 to 1,100 (+10%); Effective hit pool from 20,000 to 20,000 (0%)`,
      `3. Zeal: score +10%, equal; ${DAMAGE} from 1,000 to 1,100 (+10%); Effective hit pool from 20,000 to 20,000 (0%)`,
      `3. heatproofing: score +10%, equal; ${DAMAGE} from 1,000 to 1,100 (+10%); Effective hit pool from 20,000 to 20,000 (0%)`,
      `6. Glancing Blows: score -2.5%; ${DAMAGE} from 1,000 to 1,000 (0%); Effective hit pool from 20,000 to 19,000 (-5%)`,
      `- Disarmed: no score, no rank; ${DAMAGE} from 1,000 to not computed here; Effective hit pool from 20,000 to 30,000 (+50%)`,
      `8. Blood Magic: BREAKS Cold resistance under its cap from 70 to 0; score +200%; ${DAMAGE} from 1,000 to 3,000 (+200%); Effective hit pool from 20,000 to 20,000 (0%)`,
      `- Brutality I: not modelled, no rank; PoB counts this without: Supported Skills Gain 25% of Damage as Extra Physical Damage and 1 more; ${DAMAGE} from 1,000 to 2,000 (+100%); Effective hit pool from 20,000 to 20,000 (0%)`,
      '- Heatproffing: refused: PoB knows no passive "Heatproffing" (Heatproofing)',
      '- Slow one: not measured: over 60 s',
    ]);
  });

  it('is one for the rows in three orders, rows of one name included', () => {
    const rows = [
      ...ROWS,
      rowOf('Twin', { damage: 1300, option: 'b' }),
      rowOf('Twin', { damage: 1300, option: 'a' }),
      rowOf('Twin', { damage: 1300.004, option: 'c' }),
    ];
    const shuffled = [7, 2, 13, 0, 11, 5, 9, 1, 12, 3, 10, 4, 8, 6].flatMap((at) =>
      rows.slice(at, at + 1),
    );
    expect(shuffled).toHaveLength(rows.length);
    const ordered = JSON.stringify(orderRows(rows));
    expect(JSON.stringify(orderRows(rows.toReversed()))).toBe(ordered);
    expect(JSON.stringify(orderRows(shuffled))).toBe(ordered);
  });
});

describe('rows that print one number', () => {
  it('are called equal and stand by name', () => {
    const ranked = orderRows(ROWS).filter(({ equal }) => equal);
    expect(ranked.map(({ row, rank }) => [rank, row.name])).toEqual([
      [3, 'Heatproofing'],
      [3, 'Zeal'],
      [3, 'heatproofing'],
    ]);
    expect(ranked.every(({ figure }) => changeText(figure ?? 'infinite') === '+10%')).toBe(true);
  });

  it('are not equal across the line of what breaks something', () => {
    const rows = [rowOf('b', { losses: [coldCap] }), rowOf('a')];
    expect(orderRows(rows).map(({ row, rank, equal }) => [row.name, rank, equal])).toEqual([
      ['a', 1, false],
      ['b', 2, false],
    ]);
  });
});

describe('the counts', () => {
  it('are printed and add up', () => {
    const counts = countsOf(ROWS, 3);
    expect(counts).toEqual({
      ...{ offered: 11, measured: 8, refused: 1, notModelled: 1, notMeasured: 1, notShown: 8 },
    });
    expect(counts.measured + counts.refused + counts.notModelled + counts.notMeasured).toBe(
      counts.offered,
    );
    const table = tableOf(ROWS, 3);
    expect(table[0]).toBe('Offered 11: measured 8, refused 1, not modelled 1, not measured 1');
    expect(table).toHaveLength(2 + 3);
    expect(tableOf([])[0]).toBe('Offered 0: measured 0, refused 0, not modelled 0, not measured 0');
  });
});

describe('the words of the default score', () => {
  it('say how much of a gained hit pool counts', () => {
    expect(rulerText(rulerHere())).toContain(
      ' + 0.5 x Effective hit pool (its gain counts up to +100%)',
    );
  });
});

describe('a cost', () => {
  it('ranks the cheaper row first, and the ruler says that less is better', () => {
    const skill = { CombinedDPS: 1000, TotalEHP: 20_000, ManaHasCost: true };
    const by = [{ stat: 'ManaCost', weight: 1 }];
    const ruler = rulerOf('poe2', state({ ...skill, ManaCost: 50 }), by);
    const made = ruler.ok ? ruler.value : rulerHere();
    const costing = (name: string, cost: number): Row =>
      rowOf(name, { weighed: made.weigh(state({ ...skill, ManaCost: cost })) });
    const rows = [costing('a dear one', 60), costing('the cheap one', 40)];
    const table = tableRows(rows, { ruler: made, show: 20 });
    expect(table[1]).toBe(
      'The score adds up relative changes: 1 x Mana cost of one use (less is better)',
    );
    expect(table[2]).toMatch(
      /^1\. the cheap one: score \+20%; .*Mana cost of one use from 50 to 40 \(-20%\)$/u,
    );
    expect(table[3]).toMatch(/^2\. a dear one: score -20%; /u);
  });
});

describe('the score per point', () => {
  it('orders passives by what one point gives', () => {
    const rows = [
      rowOf('far', { damage: 1300, points: 6 }),
      rowOf('near', { damage: 1100, points: 1 }),
      rowOf('no path', { damage: 1900 }),
    ];
    const ranked = orderRows(rows, { per: 'point' });
    expect(ranked.map(({ row, rank }) => [row.name, rank])).toEqual([
      ['near', 1],
      ['far', 2],
      ['no path', null],
    ]);
    const table = tableRows(rows, { ruler: rulerHere(), show: 20, per: 'point' });
    expect(table[3]).toMatch(/^2\. far: score \+5% per point; /u);
  });
});
