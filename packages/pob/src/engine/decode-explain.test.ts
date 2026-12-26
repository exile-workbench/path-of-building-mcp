// @layer unit. S44 R1 to R3: what `explain` read off PoB keeps its shape, a number in a text is a number, and nothing else passes as one.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import { notesWith } from '../compare/compare.testkit.ts';
import { readGroup, readLine, readValues } from '../why/why.testkit.ts';
import { ReadValuesSchema } from './decode-explain.ts';
import { decodeAnswer } from './decode.ts';
import { answered } from './encoded.testkit.ts';
import type { ReadSource } from './explain-request.ts';

const SOURCES = [
  { kind: 'item', name: 'Doom Loop', slots: ['Ring 1', 'Ring 2'], lines: ['+60 to maximum Life'] },
  {
    ...{ kind: 'passive', id: 42680, name: 'Blackflame', allocated: false },
    givenBy: { slot: 'Amulet', anoint: 1 },
  },
  { kind: 'passive', id: 4, name: 'Heart of Ice', allocated: true, givenBy: null },
  { kind: 'gem', effect: 'Fireball', name: 'Fireball', placed: { group: 1, place: 2, gem: 'a' } },
  { kind: 'gem', effect: 'Spark', name: 'Spark', placed: null },
  { kind: 'option', option: 'enemyIsBoss' },
  { kind: 'option', option: null },
  { kind: 'typed', title: 'Mine' },
  { kind: 'quest', place: 'Act 3' },
  { kind: 'character', of: 'Strength' },
  { kind: 'effect', name: 'Onslaught' },
  { kind: 'unnamed' },
] as const satisfies readonly ReadSource[];

const LIFE = { id: 'life', type: 'BASE', failed: null, total: 60, off: [] } as const;

/** The reading with one line, a part of it as PoB handed it over. */
const withLine = (part: object): object => ({
  ...readValues(),
  groups: [{ ...LIFE, lines: [{ ...readLine(0, 'Life'), ...part }] }],
});

describe('the answer of explain', () => {
  const { outputs, facts } = corpusState('p2-flameblast');
  const read = readValues({ groups: [{ ...LIFE, lines: [readLine(60, 'Life')] }] });
  const end = { outputs, facts, read };

  it('holds one end without changes and two with them', () => {
    const one = { base: end, after: null };
    const two = { base: end, after: end, notes: notesWith() };

    expect(decodeAnswer('explain', answered(one))).toEqual({ ok: true, value: one });
    expect(decodeAnswer('explain', answered(two))).toEqual({ ok: true, value: two });
  });

  it('can be a refused change, so the engine stays', () => {
    const value = { refused: { code: 'does-not-fit', message: 'a ring is no belt' } };

    expect(decodeAnswer('explain', answered(value))).toEqual({ ok: true, value });
  });

  it('is broken with a second end and no notes', () => {
    const half = { base: end, after: end };

    expect(() => decodeAnswer('explain', answered(half))).toThrow('Invalid input');
  });
});

describe('what was read', () => {
  it('keeps every kind of source, a failed group, what is off and what PoB left out', () => {
    const lines = SOURCES.map((source) => readLine(5, 'Life', { source, follows: ['per 2 Str'] }));
    const read = readValues({
      groups: [
        {
          ...{ ...LIFE, lines },
          off: [
            {
              ...{ modifier: 'Life', source: { kind: 'unnamed' } },
              reason: { code: 'condition-off', condition: 'Low Life' },
            },
            {
              ...{ modifier: 'Life', source: { kind: 'unnamed' } },
              reason: { code: 'other-skills', types: ['Attack'] },
            },
          ],
        },
        { id: 'more', type: 'MORE', failed: 'attempt to index a nil value' },
        readGroup('fixed', 'OVERRIDE', { total: null }),
        readGroup('ci', 'FLAG', { total: true, lines: [readLine(true, 'ChaosInoculation')] }),
      ],
      values: new Map<string, number | boolean>([
        ['crit', 8.5],
        ['attack', false],
        ['time', Infinity],
      ]),
      breakdowns: [
        {
          ...{ name: 'Life', text: ['60 (base)'], otherTypes: 1 },
          groups: [
            { ...LIFE, lines, label: 'Player modifiers' },
            { id: 'x', type: 'INC', failed: 'no', label: '' },
          ],
        },
      ],
      notRead: [{ of: 'Doom Loop', line: '+5 to Life and Luck', rest: 'and Luck' }],
    });

    expect(ReadValuesSchema.parse(read)).toEqual(read);
  });

  it.each([
    ['100', 100],
    ['-12.5', -12.5],
    [Infinity, Infinity],
    [7, 7],
  ])('counts a value that PoB holds as %j as the number %j', (value, number) => {
    const { groups } = ReadValuesSchema.parse(withLine({ value }));

    expect(groups).toEqual([{ ...LIFE, lines: [readLine(number, 'Life')] }]);
  });

  it.each(['', 'inf', '10%', '0x10', ' 5', '1e3', 'Fire', null])(
    'refuses %j as a value',
    (value) => {
      expect(ReadValuesSchema.safeParse(withLine({ value })).success).toBe(false);
    },
  );

  it.each([
    [{ kind: 'unnamed' }, true],
    [{ kind: 'rune', name: 'a' }, false],
    [{ kind: 'unnamed', id: 5 }, false],
  ])('takes the source %j: %j', (source, isTaken) => {
    expect(ReadValuesSchema.safeParse(withLine({ source })).success).toBe(isTaken);
  });
});
