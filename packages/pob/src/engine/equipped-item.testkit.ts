// Makes a whole equipped item from the parts a test cares about, so a new field of the type changes this file only. Test code only.
import type { EquippedItem, ItemLine } from './protocol.ts';

type Part = Partial<Omit<EquippedItem, 'lines'>> & {
  readonly lines?: readonly (Omit<ItemLine, 'marks'> & Partial<Pick<ItemLine, 'marks'>>)[];
};

/** A worn rare belt with no lines, unless `part` says otherwise. */
export const equippedItem = ({ lines = [], ...part }: Part = {}): EquippedItem => ({
  slot: 'Belt',
  use: 'on',
  useCause: null,
  name: '',
  base: 'Utility Belt',
  rarity: 'RARE',
  id: 'i000000000000',
  text: '',
  type: 'Belt',
  subType: null,
  tags: [],
  itemLevel: null,
  quality: null,
  sockets: [],
  jewelSockets: 0,
  states: [],
  influences: [],
  requires: { level: 0, str: 0, dex: 0, int: 0 },
  weapon: null,
  ...part,
  lines: lines.map((line) => ({ marks: [], ...line })),
});

/** The same with explicit lines of these texts, which PoB did not understand. */
export const itemWithLines = (
  slot: string,
  texts: readonly string[],
  part: Part = {},
): EquippedItem =>
  equippedItem({
    slot,
    lines: texts.map((text) => ({ text, section: 'explicit', understood: false })),
    ...part,
  });
