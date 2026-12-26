// A formula of three terms made by hand, and a reading that fits it: 100 flat x 1.4 increased x 1.1 more = 154, of which at most 120 counts. Test code only.
import type { ReadLine, ReadValues } from '../engine/explain-request.ts';
import type { PobValue } from '../engine/protocol.ts';
import type { Formula, Question } from './formula.ts';
import { readGroup, readValues } from './why.testkit.ts';

const group = { store: 'character', under: { set: 'none' } } as const;

const FORMULA: Formula = {
  outputs: ['Pool', 'PoolTotal'],
  asks: {
    groups: [
      { ...group, id: 'flat', label: 'flat pool', type: 'BASE', names: ['Pool'] },
      { ...group, id: 'inc', label: 'increased pool', type: 'INC', names: ['Pool'] },
      { ...group, id: 'more', label: 'more pool', type: 'MORE', names: ['Pool'] },
      { ...group, id: 'rule', label: 'the rule', type: 'FLAG', names: ['Rule'] },
      { ...group, id: 'level', label: 'gem levels', type: 'BASE', names: ['GemLevel'] },
    ],
    ...{ values: [], breakdowns: [] },
  },
  steps: [
    {
      ...{ id: 'capped', output: 'Pool', label: 'Pool', joined: 'sum' },
      terms: [{ label: 'total', from: 'step', step: 'total', use: 'amount' }],
      cap: { label: 'highest pool', from: 'output', output: 'PoolMax', use: 'amount' },
    },
    {
      ...{ id: 'total', output: 'PoolTotal', label: 'Pool before the cap', joined: 'product' },
      terms: [
        { label: 'flat', from: 'group', group: 'flat', use: 'amount' },
        { label: 'increased', from: 'group', group: 'inc', use: 'percent' },
        { label: 'more', from: 'group', group: 'more', use: 'amount' },
      ],
      round: { how: 'nearest', digits: 0 },
      fixed: [{ label: 'the rule', group: 'rule', to: 1 }],
    },
  ],
  feeds: [{ group: 'level', output: 'GemLevel' }],
} as const;

const PLAIN = {
  depth: 0,
  digits: null,
  condition: null,
  follows: [],
  source: { kind: 'unnamed' },
} as const;
export const RING_FLAT: ReadLine = { ...PLAIN, value: 60, modifier: 'Pool' } as const;
export const BELT_FLAT: ReadLine = { ...PLAIN, value: 40, modifier: 'Pool' } as const;
export const RING_INCREASED: ReadLine = { ...PLAIN, value: 40, modifier: 'Pool' } as const;
export const PASSIVE_MORE: ReadLine = { ...PLAIN, value: 10, modifier: 'Pool' } as const;
export const AMULET_LEVEL: ReadLine = { ...PLAIN, value: 4, modifier: 'GemLevel' } as const;

type Hand = {
  /** PoB's outputs that read another value. */
  readonly outputs?: Readonly<Record<string, PobValue>>;
  readonly rule?: ReadLine;
  /** PoB's word for the sum of the flat ones. */
  readonly flatTotal?: number;
  readonly read?: Partial<ReadValues>;
};

/** The reading as PoB would give it, with what the test changes. */
export const handQuestion = (
  output: 'Pool' | 'PoolTotal',
  { outputs = {}, rule, flatTotal = 100, read = {} }: Hand = {},
): Question => ({
  ...{ formula: FORMULA, output },
  end: {
    outputs: new Map(Object.entries({ Pool: 154, PoolTotal: 154, PoolMax: 1000, ...outputs })),
    read: readValues({
      groups: [
        readGroup('flat', 'BASE', { total: flatTotal, lines: [RING_FLAT, BELT_FLAT] }),
        readGroup('inc', 'INC', { total: 40, lines: [RING_INCREASED] }),
        readGroup('more', 'MORE', { total: 1.1, lines: [PASSIVE_MORE] }),
        readGroup('rule', 'FLAG', {
          total: rule !== undefined,
          lines: rule === undefined ? [] : [rule],
        }),
        readGroup('level', 'BASE', { total: 4, lines: [AMULET_LEVEL] }),
      ],
      ...read,
    }),
  },
});
