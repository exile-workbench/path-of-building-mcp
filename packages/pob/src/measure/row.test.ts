// @layer unit. S41 R13: the row as data holds its whole shape, and a state that says two things at once is no row.
import { describe, expect, it } from 'vitest';
import { NO_NUMBERS } from './measure.ts';
import { RowSchema, type MeasuredRow, type UnmeasuredRow } from './row.ts';

const LIFE = {
  from: { kind: 'computed', value: 1000 },
  to: { kind: 'computed', value: 900 },
} as const;

const measured = {
  name: 'Heart of Ice',
  changes: [
    {
      kind: 'passive',
      act: 'add',
      path: [{ id: 1, as: { attribute: 'dex' } }, { id: 2 }],
      weaponSet: 0,
    },
  ],
  marks: ['allocated already'],
  status: 'measured',
  reason: null,
  score: 'infinite',
  columns: [
    { stat: 'Life', label: 'Life', ...LIFE, relative: -0.1, baseIsZero: false, weight: 0.5 },
    { stat: 'Ward', label: 'Ward', ...LIFE, relative: null, baseIsZero: true, weight: 0 },
  ],
  losses: [
    { kind: 'skill', breaks: true, what: 'Ice Shot', from: LIFE.from, to: null },
    { kind: 'output', breaks: false, what: 'Life', ...LIFE },
  ],
  gains: [
    {
      what: 'FreezeAvoidance',
      from: { kind: 'not computed here' },
      to: { kind: 'infinite' },
      condition: { text: 'the enemy is shocked', countsNow: false },
    },
  ],
  moved: [{ name: 'Life', ...LIFE }],
  wearable: { ok: false, missing: [{ what: 'level', need: 80, have: 70 }] },
  carried: [{ kind: 'rune', text: 'Iron Rune' }],
  leftBehind: [{ kind: 'anoint', text: 'Allocates Heart of Ice' }],
  notRead: ['a line of tomorrow'],
  zero: null,
  assumed: ['1 attribute passive gives Dexterity'],
  path: [
    { id: 1, name: 'Attribute' },
    { id: 2, name: 'Heart of Ice' },
  ],
  points: 2,
  pointsSpare: -1,
} as const satisfies MeasuredRow;

const refused = {
  name: 'Hart of Ice',
  changes: [],
  marks: [],
  status: 'refused',
  reason: { code: 'unknown-passive', message: 'no passive has this name', hint: 'Heart of Ice' },
  ...NO_NUMBERS,
} as const satisfies UnmeasuredRow;

const fits = (row: unknown): boolean => RowSchema.safeParse(row).success;

describe('a row', () => {
  it('comes back whole from JSON, measured, not modelled or refused', () => {
    const noPath = { path: null, points: null, pointsSpare: null };
    const zero = { code: 'no-model', text: 'PoB has no model of it' };
    const rows = [
      measured,
      { ...measured, ...noPath },
      { ...measured, status: 'not-modelled', score: null, zero },
      refused,
    ];
    for (const row of rows) {
      expect(RowSchema.parse(structuredClone(row))).toEqual(row);
    }
  });

  it('has the same fields in every state', () => {
    expect(new Set(Object.keys(refused))).toEqual(new Set(Object.keys(measured)));
  });

  it('is refused when a field is gone or a new one came', () => {
    for (const row of [measured, refused]) {
      for (const field of Object.keys(row)) {
        const rest = Object.fromEntries(Object.entries(row).filter(([name]) => name !== field));
        expect(fits(rest), field).toBe(false);
      }
      expect(fits({ ...row, price: 1 })).toBe(false);
    }
  });

  it.each([
    ['a refused row with a score', { ...refused, score: 0 }],
    ['a refused row with a figure', { ...refused, moved: measured.moved }],
    ['a refused row with no reason', { ...refused, reason: null }],
    ['a measured row with a reason', { ...measured, reason: refused.reason }],
    ['a row not modelled that has a rank', { ...measured, status: 'not-modelled', score: 0 }],
    ['a path without its cost', { ...measured, points: null }],
    ['an infinite number', { ...measured, score: Infinity }],
    ['a value that is null', { ...measured, moved: [{ name: 'Life', ...LIFE, to: null }] }],
    [
      'a relative change from 0',
      { ...measured, columns: [{ ...measured.columns[1], relative: 1 }] },
    ],
    [
      'a lost output that breaks',
      { ...measured, losses: [{ ...measured.losses[1], breaks: true }] },
    ],
    ['an item out of reach for no reason', { ...measured, wearable: { ok: false, missing: [] } }],
  ])('is never %s', (_, row) => {
    expect(fits(row)).toBe(false);
  });
});
