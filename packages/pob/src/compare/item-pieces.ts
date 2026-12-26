// The items of the other build as candidates on the first one (S43 R37, R39): which item is which, the slot each takes, and the two hands of a set that go over together.
import type { Game } from '@exile-workbench/contracts';
import { isHisSlot } from '../answers/squire.ts';
import type { AskedChange } from '../changes/change.ts';
import type { BuildFacts, EquippedItem } from '../engine/protocol.ts';
import { compareCopies } from '../same/unique.ts';
import { itemTitle } from './breaks.ts';
import type { Part, Piece, Pieces } from './piece.ts';

/** A jewel in a socket of the tree: it goes over with the tree. */
export const TREE_SOCKET: RegExp = /^Jewel \d+$/u;

const HAND = /^(?<whose>Squire )?Weapon [12](?<set> Swap)?$/u;

// The places of one kind hold their items in any order, but the two hands and the two weapon sets are no such places.
const placesOf = (slot: string): string =>
  /^(?:Squire )?Weapon/u.test(slot) ? slot : slot.replace(/ \d+$/u, '');

/** One item in two texts. */
export const isSameItem = (game: Game, a: EquippedItem, b: EquippedItem): boolean =>
  a.id === b.id || compareCopies(game, a.text, b.text).kind === 'the-same-lines';

type ItemPair = { readonly theirs: EquippedItem; readonly slot: string };

/** The items with no equal, each with the slot it would take: its own, or that of one with no equal where its own holds one that both have. */
const itemsToTake = (
  game: Game,
  mine: readonly EquippedItem[],
  theirs: readonly EquippedItem[],
): { readonly take: readonly ItemPair[]; readonly left: readonly EquippedItem[] } => {
  const left = [...mine];
  const takeEqual = (item: EquippedItem, isPlace: (slot: string) => boolean): boolean => {
    const at = left.findIndex((own) => isPlace(own.slot) && isSameItem(game, own, item));
    return at !== -1 && left.splice(at, 1).length > 0;
  };
  const apart = theirs
    .filter((item) => !takeEqual(item, (slot) => slot === item.slot))
    .filter((item) => !takeEqual(item, (slot) => placesOf(slot) === placesOf(item.slot)));
  const held = new Set(mine.filter((item) => !left.includes(item)).map(({ slot }) => slot));
  const take = apart.map((item): ItemPair => {
    const isFree = !held.has(item.slot);
    const at = left.findIndex(({ slot }) =>
      isFree ? slot === item.slot : placesOf(slot) === placesOf(item.slot),
    );
    const [own] = at === -1 ? [] : left.splice(at, 1);
    const slot = own?.slot ?? item.slot;
    held.add(slot);
    return { theirs: item, slot };
  });
  return { take, left };
};

const isUnique = ({ rarity }: EquippedItem): boolean => rarity === 'UNIQUE' || rarity === 'RELIC';

const lineText = (line: string | null): string => (line === null ? 'no such line' : `"${line}"`);

const copyLines = (game: Game, own: EquippedItem, item: EquippedItem): readonly string[] => {
  const copies = compareCopies(game, own.text, item.text);
  return copies.kind === 'lines-differ' && isUnique(item)
    ? [
        `Two copies of one unique: ${copies.lines
          .map(({ mine, theirs }) => `yours ${lineText(mine)}, theirs ${lineText(theirs)}`)
          .join('; ')}`,
      ]
    : [];
};

type Worn = readonly EquippedItem[];

/** The main hand and the off hand of a set go over together, and one that is empty there is emptied. Null = there is no off hand to think of. */
const bothHandsOf = (
  game: Game,
  { mine, theirs }: { readonly mine: Worn; readonly theirs: Worn },
  { whose, set }: { readonly whose: string; readonly set: string },
): Piece | null => {
  const inHand = (worn: Worn, hand: 1 | 2): EquippedItem | undefined =>
    worn.find(({ slot }) => slot === `${whose}Weapon ${String(hand)}${set}`);
  const [own, ownOff] = [inHand(mine, 1), inHand(mine, 2)];
  const [its, itsOff] = [inHand(theirs, 1), inHand(theirs, 2)];
  if (ownOff === undefined && itsOff === undefined) {
    return null;
  }
  const titles = (hands: readonly (EquippedItem | undefined)[]): string => {
    const held = hands.flatMap((item) => (item === undefined ? [] : [itemTitle(item)]));
    return held.length === 0 ? 'nothing' : held.join(' and ');
  };
  const copied = (a: EquippedItem | undefined, b: EquippedItem | undefined): readonly string[] =>
    a === undefined || b === undefined ? [] : copyLines(game, a, b);
  // Each slot once, so `change` takes the list: PoB looks at the two hands when both are done, not between.
  const inPlaceOf = (
    old: EquippedItem | undefined,
    item: EquippedItem | undefined,
  ): AskedChange[] => {
    if (item !== undefined) {
      return [{ kind: 'item', slot: item.slot, text: item.text }];
    }
    return old === undefined ? [] : [{ kind: 'empty', slot: old.slot }];
  };
  return {
    name: `${whose === '' ? 'Both hands' : 'Both hands of the Squire'}${set === '' ? '' : ' of the second weapon set'}: ${titles([its, itsOff])} for ${titles([own, ownOff])}`,
    about: [...copied(own, its), ...copied(ownOff, itsOff)],
    from: 'build',
    changes: [...inPlaceOf(own, its), ...inPlaceOf(ownOff, itsOff)],
  };
};

/** Each weapon alone where it `fits`, else both hands of its set, once. */
export const withBothHands = (found: Pieces, fits: (piece: Piece) => boolean): Pieces => {
  const told = new Set<string>();
  return {
    ...found,
    pieces: found.pieces.flatMap((piece): readonly Piece[] => {
      const { bothHands, ...alone } = piece;
      if (bothHands === undefined || fits(piece)) {
        return [alone];
      }
      const isTold = told.has(bothHands.name);
      told.add(bothHands.name);
      return isTold ? [] : [bothHands];
    }),
  };
};

/** The items outside the tree that have no equal, a piece for each slot. */
export const itemParts = (game: Game, first: BuildFacts, other: BuildFacts): Part => {
  const outside = ({ items }: BuildFacts): readonly EquippedItem[] =>
    items.filter(
      ({ slot }) => !TREE_SOCKET.test(slot) && (first.squire !== undefined || !isHisSlot(slot)),
    );
  const worn = outside(first);
  const theirWorn = outside(other);
  const { take, left } = itemsToTake(game, worn, theirWorn);
  const names = new Set(first.items.map(({ name }) => name));
  return {
    pieces: take.map(({ theirs, slot }) => {
      const own = worn.find((item) => item.slot === slot);
      const hand = HAND.exec(slot);
      const bothHands =
        hand === null
          ? null
          : bothHandsOf(
              game,
              { mine: worn, theirs: theirWorn },
              {
                whose: hand.groups?.['whose'] ?? '',
                set: hand.groups?.['set'] ?? '',
              },
            );
      return {
        ...(bothHands === null ? {} : { bothHands }),
        from: 'build',
        name: `${slot}: ${itemTitle(theirs)} for ${own === undefined ? 'nothing' : itemTitle(own)}`,
        about: own === undefined ? [] : copyLines(game, own, theirs),
        changes: [{ kind: 'item', slot, text: theirs.text }],
      };
    }),
    onlyMine: left.map((item) => `${item.slot}: ${itemTitle(item)}`),
    lacks: other.items.filter((item) => isUnique(item) && !names.has(item.name)).map(itemTitle),
  };
};
