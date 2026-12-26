// A reading of PoB made by hand for the tests of this folder: a line, a group, a source, a whole reading. Test code only.
import type {
  ModifierType,
  ReadAsk,
  ReadGroup,
  ReadLine,
  ReadSource,
  ReadValues,
} from '../engine/explain-request.ts';
import { totalOf } from './formula.ts';

export const fromItem = (name: string, ...slots: readonly string[]): ReadSource => ({
  ...{ kind: 'item', name, slots, lines: [] },
});

export const fromPassive = (id: number, name: string): ReadSource => ({
  ...{ kind: 'passive', id, name, allocated: true, givenBy: null },
});

/** A line of a ring in Ring 1 that stands in the asked list and hangs on nothing, unless `over` says otherwise. */
export const readLine = (
  value: ReadLine['value'],
  modifier: string,
  over: Partial<ReadLine> = {},
): ReadLine => ({
  ...{ value, modifier, depth: 0, digits: null, condition: null, follows: [] },
  source: fromItem('Doom Loop', 'Ring 1'),
  ...over,
});

/** `total` is PoB's word, so the test says it. */
export const readGroup = (
  id: string,
  type: ModifierType,
  {
    total,
    lines = [],
  }: { readonly total: number | boolean | null; readonly lines?: readonly ReadLine[] },
): Extract<ReadGroup, { readonly failed: null }> => ({
  ...{ id, type, failed: null, total, lines, off: [] },
});

export const readValues = (over: Partial<ReadValues> = {}): ReadValues => ({
  ...{ groups: [], values: new Map(), breakdowns: [], notRead: [] },
  ...over,
});

// The two constants of PoB the resistances of PoE2 read.
const CONSTANTS = { 'constants/ResistFloor': -200, 'constants/MaxResistCap': 90 } as const;

/** What a PoB with these lines, by the id of their group, answers to any ask: every other group and breakdown is empty. */
export const playedReading = (
  ask: ReadAsk,
  lines: Readonly<Record<string, readonly ReadLine[]>> = {},
): ReadValues =>
  readValues({
    groups: ask.groups.map((group) => {
      const own = lines[group.id] ?? [];
      return readGroup(group.id, group.type, { total: totalOf(group, own), lines: own });
    }),
    values: new Map(
      Object.entries(CONSTANTS).filter(([id]) => ask.values.some((value) => value.id === id)),
    ),
    breakdowns: ask.breakdowns.map((name) => ({ name, text: [], groups: [], otherTypes: 0 })),
  });
