// The slot table: how a slot is searched, or why it is not.
import type { Game } from '@exile-workbench/contracts';
import { HIS_SLOT, isHisSlot } from '../../answers/squire.ts';
import type { AtLeastOne, SlotLookup, SlotRefusal } from '../types.ts';
import { slotsPoe1 } from './slots-poe1.ts';
import { NOT_FOR_SQUIRE, slotsPoe2, type SlotTable, type TypeRow } from './slots-poe2.ts';

export type SlotAsk = {
  /** PoB's slot name, for example 'Weapon 1 Swap', or one of the Squire: 'Squire Gloves'. */
  readonly slot: string;
  /** The worn base's type as PoB's list of bases names it, the subtype after a colon: 'Flask: Life'. Null for an empty slot. */
  readonly baseType: string | null;
  /** The worn base's tags, empty for an empty slot. */
  readonly tags: readonly string[];
  /** The type the caller asks for. An empty slot that takes several needs it. */
  readonly type: string | null;
  /**
   * The base type in the other hand of the same weapon set: it narrows what an empty hand takes. Left out when that hand
   * is empty, or when a passive lets a two-handed weapon stand beside another item.
   */
  readonly otherHand?: string;
};

type Named = TypeRow & { readonly name: string };

const typesOf = (row: Named): AtLeastOne<string> => row.types ?? [row.name];

const namedRows = (table: SlotTable): readonly Named[] =>
  Object.entries(table.rows).map(([name, row]) => ({ ...row, name }));

/** A type with its subtype, then without: a subtype no row names belongs to its type's row. */
const namesFor = (type: string): readonly string[] => [type, type.split(':')[0] ?? type];

const rowOfBase = (
  rows: readonly Named[],
  baseType: string,
  tags: readonly string[],
): Named | undefined => {
  const buckler = tags.includes('buckler')
    ? rows.find(({ name }) => name === 'Buckler')
    : undefined;
  return (
    buckler ??
    namesFor(baseType)
      .map((type) => rows.find((row) => typesOf(row).includes(type)))
      .find((row) => row !== undefined)
  );
};

const reasonFor = (table: SlotTable, type: string): string | undefined =>
  namesFor(type)
    .map((name) => table.refused[name])
    .find((reason) => reason !== undefined);

const goesInto = (row: Named, slot: string): boolean => {
  // 'Weapon 1 Swap' -> 'Weapon 1', 'Ring 2' -> 'Ring', 'Boots Abyssal Socket 1' -> 'Abyssal Socket'.
  const anySet = slot.replace(/^(Weapon \d)(?: Swap| Set 3)/, '$1');
  const socket = /(?:Abyssal|Jewel) Socket(?= \d+$)/.exec(anySet)?.[0];
  return socket === undefined
    ? row.slots.includes(anySet) || row.slots.includes(anySet.replace(/ \d+$/, ''))
    : row.slots.includes(socket);
};

/** May the two stand in one weapon set: PoB's `IsItemValidForSlot` for Weapon 2, without the passives that widen it. */
const pairs = (game: Game, main: Named, off: Named): boolean => {
  if (main.hand !== 'one') {
    return main.name === 'Bow' && off.name === 'Quiver';
  }
  if (off.hand === undefined) {
    return off.name !== 'Quiver';
  }
  return game === 'poe1'
    ? (main.name === 'Wand') === (off.name === 'Wand')
    : off.name === 'Sceptre' || (main.name !== 'Wand' && main.name !== 'Sceptre');
};

const refuse = (refusal: SlotRefusal): SlotLookup => ({ ok: false, refusal });
const notSearchable = (reason: string): SlotLookup =>
  refuse({ code: 'slot-not-searchable', reason });

type Search = {
  readonly game: Game;
  readonly table: SlotTable;
  readonly rows: readonly Named[];
  /** The slot without its owner: the Squire's take what the character's take. */
  readonly place: string;
};

/** PoB's slot of the character that has the name, for a slot of the Squire too. */
export const ownerless = (game: Game, slot: string): string =>
  game === 'poe2' && isHisSlot(slot) ? slot.slice(HIS_SLOT.length) : slot;

const found = ({ game }: Search, slot: string, row: Named): SlotLookup => {
  const { category, queryModsKey } = row;
  return { ok: true, row: { game, slot, types: typesOf(row), category, queryModsKey } };
};

const wornRow = (search: Search, ask: SlotAsk, baseType: string): SlotLookup => {
  const { slot, tags, type } = ask;
  const row = baseType in search.table.refused ? undefined : rowOfBase(search.rows, baseType, tags);
  if (row === undefined) {
    const reason = reasonFor(search.table, baseType) ?? 'the slot table has no row for it';
    return notSearchable(`${baseType}: ${reason}`);
  }
  if (!goesInto(row, search.place)) {
    return notSearchable(`the slot table has no search of a ${row.name} for ${slot}`);
  }
  if (type !== null && type !== row.name && !typesOf(row).includes(type)) {
    return refuse({
      code: 'bad-arguments',
      reason: `${slot} holds a ${row.name}: only an empty slot is searched for another type, not for ${type}`,
      types: [row.name],
    });
  }
  return found(search, slot, row);
};

/** The rows an empty slot takes, beside what the other hand holds. */
const fitting = (
  { game, rows, place }: Search,
  { slot, otherHand }: Pick<SlotAsk, 'slot' | 'otherHand'>,
): readonly Named[] => {
  const inSlot = rows.filter(
    (row) => goesInto(row, place) && !(isHisSlot(slot) && NOT_FOR_SQUIRE.includes(row.name)),
  );
  const other = otherHand === undefined ? undefined : rowOfBase(rows, otherHand, []);
  if (other === undefined) {
    return inSlot;
  }
  return inSlot.filter((row) =>
    place.startsWith('Weapon 2') ? pairs(game, other, row) : pairs(game, row, other),
  );
};

const emptyRow = (search: Search, ask: SlotAsk): SlotLookup => {
  const { slot, type, otherHand } = ask;
  const [first, ...rest] = fitting(search, ask);
  if (first === undefined) {
    const beside = otherHand === undefined ? '' : ` beside a ${otherHand}`;
    return notSearchable(`the slot table has nothing for ${slot}${beside}`);
  }
  const types: AtLeastOne<string> = [first.name, ...rest.map(({ name }) => name)];
  if (type === null) {
    return rest.length === 0
      ? found(search, slot, first)
      : refuse({
          code: 'bad-arguments',
          reason: `${slot} is empty and takes several types: name one of them in \`type\``,
          types,
        });
  }
  const asked = [first, ...rest].find((row) => row.name === type || typesOf(row).includes(type));
  if (asked !== undefined) {
    return found(search, slot, asked);
  }
  const reason = reasonFor(search.table, type);
  return reason === undefined
    ? refuse({ code: 'bad-arguments', reason: `${slot} does not take the type ${type}`, types })
    : notSearchable(`${type}: ${reason}`);
};

/** How this slot is searched. A worn base decides its own row, an empty slot goes by `type`. */
export const slotRowOf = (game: Game, ask: SlotAsk): SlotLookup => {
  const table = game === 'poe1' ? slotsPoe1() : slotsPoe2();
  const search = { game, table, rows: namedRows(table), place: ownerless(game, ask.slot) };
  return ask.baseType === null ? emptyRow(search, ask) : wornRow(search, ask, ask.baseType);
};
