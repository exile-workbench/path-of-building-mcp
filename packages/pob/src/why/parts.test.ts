// @layer unit. S44 R10: the part of a source is the fall of the formula without all its lines at once, and a part of 0 says why.
import { describe, expect, it } from 'vitest';
import type { ReadLine } from '../engine/explain-request.ts';
import type { FoundSource, SourceWithLines } from './explanation.ts';
import type { Formula } from './formula.ts';
import {
  AMULET_LEVEL,
  BELT_FLAT,
  handQuestion,
  PASSIVE_MORE,
  RING_FLAT,
  RING_INCREASED,
} from './hand-formula.testkit.ts';
import { partsOf } from './parts.ts';
import { readGroup, readLine, readValues } from './why.testkit.ts';

const OFF = { kind: 'empty', slot: 'Ring 1' } as const;
const from = (read: readonly ReadLine[], feeds: FoundSource['feeds'] = []): SourceWithLines => ({
  source: {
    ...{ kind: 'item', name: 'Doom Loop', where: 'Ring 1', lines: [], feeds },
    ...{ change: [OFF], asked: [OFF], noChange: null },
  },
  read,
});

const LEVELS = [{ output: 'GemLevel', amount: 4 }] as const;

describe('the part of a source', () => {
  it('is what the formula loses without all its lines at once, with its share, and adds up to no total', () => {
    // 40 x 1.1 = 44 without the ring, 60 x 1.4 x 1.1 = 92.4 without the belt, 100 x 1.4 without the passive.
    const parts = partsOf(handQuestion('PoolTotal'), [
      from([RING_FLAT, RING_INCREASED]),
      from([BELT_FLAT]),
      from([PASSIVE_MORE]),
    ]);

    expect(parts).toEqual([
      { part: { amount: 110, relative: 110 / 154 }, noPart: null },
      { part: { amount: 62, relative: 62 / 154 }, noPart: null },
      { part: { amount: 14, relative: 14 / 154 }, noPart: null },
    ]);
  });

  it('is null for one that only feeds, and for one that has no line in the formula', () => {
    const [feeding, other, both] = partsOf(handQuestion('PoolTotal'), [
      from([AMULET_LEVEL], LEVELS),
      from([]),
      from([AMULET_LEVEL, BELT_FLAT], LEVELS),
    ]);

    expect(feeding).toEqual({
      part: null,
      noPart: 'it works through GemLevel, so this formula does not show its part',
    });
    expect(other).toEqual({ part: null, noPart: 'none of its lines stands in this formula' });
    expect(both?.part?.amount).toBe(62);
  });

  it('is 0 above a cap, and counts again as far as it falls below', () => {
    const capped = handQuestion('Pool', { outputs: { Pool: 100, PoolMax: 100 } });
    const [belt, passive] = partsOf(capped, [from([BELT_FLAT]), from([PASSIVE_MORE])]);

    expect(belt).toEqual({ part: { amount: 8, relative: 0.08 }, noPart: null });
    expect(passive).toEqual({
      part: { amount: 0, relative: 0 },
      noPart: '"Pool" stays at its cap without it',
    });
  });

  it('is 0 under a fixed value, and the rule itself holds the number down', () => {
    const rule = readLine(true, 'Rule');
    const question = handQuestion('PoolTotal', { outputs: { PoolTotal: 1 }, rule });
    const [ring, itself] = partsOf(question, [from([RING_FLAT]), from([rule])]);

    expect(ring).toEqual({
      part: { amount: 0, relative: 0 },
      noPart:
        '"Pool before the cap" is fixed by "the rule", its lines give nothing while that stands',
    });
    expect(itself).toEqual({ part: { amount: -153, relative: -153 }, noPart: null });
  });

  it('is 0 when the rounding takes it, and when it bears on nothing', () => {
    const dust = readLine(0.1, 'Pool');
    const { read } = handQuestion('PoolTotal').end;
    const withFlat = (lines: readonly ReadLine[], total: number): typeof read =>
      readValues({
        groups: [readGroup('flat', 'BASE', { total, lines }), ...read.groups.slice(1)],
      });
    const [tiny] = partsOf(
      handQuestion('PoolTotal', { read: withFlat([RING_FLAT, BELT_FLAT, dust], 100.1) }),
      [from([dust])],
    );
    const [onNothing] = partsOf(
      handQuestion('PoolTotal', { outputs: { PoolTotal: 0 }, read: withFlat([], 0) }),
      [from([PASSIVE_MORE])],
    );

    expect(tiny).toEqual({
      part: { amount: 0, relative: 0 },
      noPart: "what it adds is lost in Path of Building's rounding",
    });
    expect(onNothing).toEqual({
      part: { amount: 0, relative: null },
      noPart: 'the formula makes the same number without it',
    });
  });

  it('is lost in no rounding when a later step takes it times 0', () => {
    const line = readLine(50, 'Mana');
    const formula: Formula = {
      outputs: ['Shield'],
      asks: {
        groups: [
          {
            ...{ id: 'mana', label: 'mana', store: 'character', under: { set: 'none' } },
            ...{ type: 'BASE', names: ['Mana'] },
          },
        ],
        ...{ values: [], breakdowns: [] },
      },
      steps: [
        {
          ...{ id: 'shield', output: 'Shield', label: 'Shield', joined: 'product' },
          terms: [
            { label: 'mana', from: 'step', step: 'mana', use: 'amount' },
            { label: 'the share that is given', from: 'number', number: 0 },
          ],
        },
        {
          ...{ id: 'mana', output: null, label: 'mana', joined: 'sum' },
          terms: [{ label: 'mana', from: 'group', group: 'mana', use: 'amount' }],
        },
      ],
      feeds: [],
    };
    const read = readValues({ groups: [readGroup('mana', 'BASE', { total: 50, lines: [line] })] });
    const end = { outputs: new Map([['Shield', 0]]), read };

    expect(partsOf({ formula, end, output: 'Shield' }, [from([line])])).toEqual([
      {
        part: { amount: 0, relative: null },
        noPart: 'the formula makes the same number without it',
      },
    ]);
  });

  it('takes the quotient of a divided term as it was, so the rest does not fill the hole', () => {
    const line = readLine(50, 'Base');
    const formula: Formula = {
      outputs: ['Hit'],
      asks: {
        groups: [
          {
            ...{ id: 'base', label: 'base', store: 'skill', under: { set: 'none' } },
            ...{ type: 'BASE', names: ['Base'] },
          },
        ],
        ...{ values: [], breakdowns: ['Hit'] },
      },
      steps: [
        {
          ...{ id: 'hit', output: 'Hit', label: 'Hit', joined: 'product' },
          terms: [
            { label: 'base', from: 'group', group: 'base', use: 'amount' },
            {
              ...{ label: 'what the enemy lets through', from: 'divided' },
              printed: { breakdown: 'Hit', line: /^x ([\d.]+)/u, silent: null },
            },
          ],
        },
      ],
      feeds: [],
    };
    const read = readValues({
      groups: [readGroup('base', 'BASE', { total: 200, lines: [readLine(150, 'Base'), line] })],
      breakdowns: [{ name: 'Hit', text: ['x 1.500'], groups: [], otherTypes: 0 }],
    });
    const end = { outputs: new Map([['Hit', 300]]), read };

    expect(partsOf({ formula, end, output: 'Hit' }, [from([line])])).toEqual([
      { part: { amount: 75, relative: 0.25 }, noPart: null },
    ]);
  });

  it('is null for every source, with the reason, where the number is not rebuilt', () => {
    const question = handQuestion('PoolTotal', { outputs: { PoolTotal: 200 } });

    expect(partsOf(question, [from([RING_FLAT]), from([])])).toEqual(
      Array.from({ length: 2 }, () => ({
        part: null,
        noPart:
          'the number is not rebuilt: the parts of "Pool before the cap" make 154, Path of Building shows 200, a difference of 46',
      })),
    );
  });
});
