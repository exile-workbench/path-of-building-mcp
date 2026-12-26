// What a change puts on, and what the character or the Squire lacks to wear it.
import { hisLacks, isHisSlot } from '../answers/squire.ts';
import { numberOf } from '../answers/value.ts';
import type { BuildFacts, EquippedItem, Measurement } from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import type { Wearable } from '../measure/row.ts';

type Dressed = {
  readonly base: Measurement;
  readonly after: Measurement;
  readonly notes: Pick<TryNotes, 'touched'>;
};

const itemIn = ({ items }: BuildFacts, slot: string): EquippedItem | undefined =>
  items.find((item) => item.slot === slot);

/** The same item with another anoint or other runes: nobody puts a new one on. */
const isRedressed = (worn: EquippedItem, now: EquippedItem): boolean => {
  const own = ({ name, base, rarity, lines }: EquippedItem): string =>
    JSON.stringify([
      name,
      base,
      rarity,
      lines.filter(({ section }) => section !== 'enchant' && section !== 'rune'),
    ]);
  return own(worn) === own(now);
};

export const itemsThatCame = ({ base, after, notes }: Dressed): readonly EquippedItem[] =>
  notes.touched.flatMap((touched) => {
    // What the Squire's item asks for is no need of the character, and what he has can be unknown.
    const isJudged =
      touched.kind === 'slot' &&
      (!isHisSlot(touched.slot) || (after.facts.squire?.attributes ?? null) !== null);
    const now = isJudged ? itemIn(after.facts, touched.slot) : undefined;
    const worn = now === undefined ? undefined : itemIn(base.facts, now.slot);
    return now === undefined || (worn !== undefined && isRedressed(worn, now)) ? [] : [now];
  });

export type Missing = Extract<Wearable, { readonly ok: false }>['missing'][number];

export const ATTRIBUTES = [
  { what: 'str', output: 'Str', word: 'Strength' },
  { what: 'dex', output: 'Dex', word: 'Dexterity' },
  { what: 'int', output: 'Int', word: 'Intelligence' },
] as const;

export const missingOf = (
  item: EquippedItem,
  { outputs, facts }: Measurement,
): readonly Missing[] => {
  if (isHisSlot(item.slot)) {
    return hisLacks(facts).flatMap(({ item: his, ...lack }) => (his === item ? [lack] : []));
  }
  const { level } = facts.identity;
  const isShort = (output: string, need: number, have: number): boolean => {
    // PoB counts the needs of what is in use, with all that lowers or ignores them. The rest is compared as it stands.
    const counted = numberOf(outputs, `Req${output}`) ?? 0;
    return need > have && (item.use !== 'on' || counted > have);
  };
  return [
    ...(item.requires.level > level
      ? [{ what: 'level', need: item.requires.level, have: level } as const]
      : []),
    ...ATTRIBUTES.flatMap(({ what, output }) => {
      const [need, have] = [item.requires[what], numberOf(outputs, output) ?? 0];
      return isShort(output, need, have) ? [{ what, need, have }] : [];
    }),
  ];
};
