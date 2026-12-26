// What differs in the items of two builds: each place of each set and tree by the item it holds, and the items nothing wears (S43 R34).
import type { Game } from '@exile-workbench/contracts';
import { HIS_SLOT } from '../answers/squire.ts';
import { elementsOf, type XmlElement } from '../builds/build-id.ts';
import {
  inOtherOrder,
  isBoth,
  namedAttributes,
  pairedBy,
  unnamedIn,
  type Both,
  type Difference,
  type Either,
  type Finding,
  type InSet,
} from './difference.ts';
import {
  attribute,
  bare,
  childNamed,
  childrenNamed,
  formOf,
  isReordered,
  sameElement,
  textOf,
} from './elements.ts';
import { itemLines, itemNameOf, linePairs, type LinePair, type TextLine } from './item-lines.ts';
import { takenOnce } from './same-tree.ts';
import { pairedSets, SET_KINDS, type SetPair } from './sets.ts';
import { itemsById, jewelSlot } from './spec.ts';

const VARIANT_WORDS = {
  variant: 'variant',
  variantAlt: 'second variant',
  variantAlt2: 'third variant',
  variantAlt3: 'fourth variant',
  variantAlt4: 'fifth variant',
  variantAlt5: 'sixth variant',
} as const;

type Place = {
  readonly part: 'item' | 'jewel';
  readonly set: InSet | null;
  readonly place: string;
};

const ITEM = 'Items/Item';
const ROLLS = `${ITEM}/ModRange`;

// Two copies of one item under two ids are one item.
const bodyOf = (item: XmlElement): XmlElement => ({
  ...item,
  attributes: new Map([...item.attributes].filter(([name]) => name !== 'id')),
});
const sameItem = ({ mine, theirs }: Either<XmlElement>): boolean =>
  mine === null || theirs === null || mine === theirs
    ? mine === theirs
    : sameElement(bodyOf(mine), bodyOf(theirs));

const thousandths = (roll: string): string => Number(roll).toFixed(3);

const rollsIn = (item: XmlElement): readonly string[] =>
  childrenNamed(item, 'ModRange').map((roll) => thousandths(attribute(roll, 'range')));

const minus = (list: readonly string[], taken: readonly string[]): readonly string[] => {
  const left = [...taken];
  return list.filter((value) => {
    const at = left.indexOf(value);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
};

// PoB writes each line's roll once more beside the text, by the line's number. A line that differs explains one such roll of its side.
const hasOtherRolls = (items: Both<XmlElement>, pairs: readonly LinePair[]): boolean => {
  if (pairs.every(({ mine, theirs }) => (mine ?? theirs)?.kind !== 'line')) {
    const [mine, theirs] = [items.mine, items.theirs].map((item) =>
      bare('Item', childrenNamed(item, 'ModRange')),
    );
    return mine !== undefined && theirs !== undefined && !sameElement(mine, theirs);
  }
  const explained = (side: 'mine' | 'theirs'): readonly string[] =>
    pairs.flatMap((pair) => {
      const line = pair[side];
      return line?.kind === 'line'
        ? [thousandths(/\{range:([\d.-]+)/u.exec(line.written)?.[1] ?? '0.5')]
        : [];
    });
  const [a, b] = [rollsIn(items.mine), rollsIn(items.theirs)];
  return (
    minus(minus(a, b), explained('mine')).length > 0 ||
    minus(minus(b, a), explained('theirs')).length > 0
  );
};

const lineFindings = (pairs: readonly LinePair[], as: Place): readonly Difference[] =>
  pairs.map(({ mine, theirs }) => {
    // Two lines that say the same differ in their tags or in how the roll is written.
    const by = mine?.shown === theirs?.shown ? 'written' : 'shown';
    const what = (mine ?? theirs)?.kind ?? 'line';
    return { ...as, what, mine: mine?.[by] ?? null, theirs: theirs?.[by] ?? null };
  });

const restOf = (
  lines: readonly TextLine[],
  pairs: readonly (TextLine | null)[],
): readonly string[] => lines.filter((line) => !pairs.includes(line)).map(({ written }) => written);

const changedItem = (game: Game, items: Both<XmlElement>, as: Place): readonly Finding[] => {
  const where = as.place;
  const [a, b] = [textOf(items.mine), textOf(items.theirs)];
  const [mine, theirs] = [itemLines(game, a), itemLines(game, b)];
  const pairs = linePairs(mine, theirs, 'written');
  const isMoved = isReordered(
    restOf(
      mine,
      pairs.map((pair) => pair.mine),
    ),
    restOf(
      theirs,
      pairs.map((pair) => pair.theirs),
    ),
  );
  const isWrittenOtherwise = a !== b && pairs.length === 0 && !isMoved;
  return [
    ...lineFindings(pairs, as),
    ...namedAttributes(items, VARIANT_WORDS, as),
    ...(isMoved ? [inOtherOrder(`${ITEM} (its lines)`, where)] : []),
    ...(isWrittenOtherwise ? [{ element: `${ITEM} (how its text is written)`, where }] : []),
    ...(hasOtherRolls(items, pairs) ? [{ element: ROLLS, where }] : []),
    ...unnamedIn(
      { ...items, path: ITEM, where },
      {
        attributes: ['id', ...Object.keys(VARIANT_WORDS)],
        children: ['ModRange'],
        text: 'handled',
      },
    ),
  ];
};

const itemFindings = (game: Game, items: Either<XmlElement>, as: Place): readonly Finding[] => {
  if (sameItem(items)) {
    return [];
  }
  if (isBoth(items)) {
    return changedItem(game, items, as);
  }
  const nameOf = (item: XmlElement | null): string | null =>
    item === null ? null : itemNameOf(game, textOf(item));
  return [{ ...as, what: 'item', mine: nameOf(items.mine), theirs: nameOf(items.theirs) }];
};

type Held = { readonly items: Either<XmlElement>; readonly findings: readonly Finding[] };

type Holders = {
  readonly pair: SetPair;
  readonly path: string;
  /** The attribute that names the place. */
  readonly key: string;
  readonly listOf: (set: XmlElement) => readonly XmlElement[];
  readonly as: (key: string) => Place;
};

type Roots = Both<XmlElement> & { readonly game: Game };

const ACTIVE_WORDS = { active: 'on', note: 'note' } as const;

// The places of one set or one tree, each with the items the two builds have there.
const heldIn = (roots: Roots, { pair, path, key, listOf, as }: Holders): readonly Held[] => {
  const all = { mine: itemsById(roots.mine), theirs: itemsById(roots.theirs) };
  const lists = [pair.mine, pair.theirs].map((set) => (set === null ? [] : listOf(set)));
  const { pairs, isMoved } = pairedBy(lists[0] ?? [], lists[1] ?? [], (one) => attribute(one, key));
  const held = pairs.map(({ mine, theirs }): Held => {
    const idOf = (one: XmlElement | null): string => (one === null ? '' : attribute(one, 'itemId'));
    const items = {
      mine: all.mine.get(idOf(mine)) ?? null,
      theirs: all.theirs.get(idOf(theirs)) ?? null,
    };
    // A set one build lacks is named as a whole.
    if (!isBoth(pair)) {
      return { items, findings: [] };
    }
    const place = as(attribute(mine ?? theirs ?? bare(''), key));
    const where = place.place;
    const found = itemFindings(roots.game, items, place);
    if (mine === null || theirs === null) {
      return { items, findings: found.length > 0 ? found : [{ element: path, where }] };
    }
    const holders = { mine, theirs };
    return {
      items,
      findings: [
        ...found,
        ...namedAttributes(holders, ACTIVE_WORDS, place),
        ...unnamedIn(
          { ...holders, path, where },
          { attributes: [...Object.keys(ACTIVE_WORDS), ...(found.length > 0 ? ['itemId'] : [])] },
        ),
      ],
    };
  });
  return isMoved && isBoth(pair)
    ? [
        ...held,
        { items: { mine: null, theirs: null }, findings: [inOtherOrder(path, pair.set.title)] },
      ]
    : held;
};

const placesIn = (roots: Roots): readonly Held[] => [
  ...pairedSets(roots, SET_KINDS.items).flatMap((pair) =>
    heldIn(roots, {
      pair,
      path: 'Items/ItemSet/Slot',
      key: 'name',
      listOf: (set) => childrenNamed(set, 'Slot'),
      as: (slot) => ({
        ...{ part: 'item', set: pair.set },
        place: pair.isSquires ? `${HIS_SLOT}${slot}` : slot,
      }),
    }),
  ),
  ...pairedSets(roots, SET_KINDS.tree).flatMap((pair) =>
    heldIn(roots, {
      pair,
      path: 'Tree/Spec/Sockets/Socket',
      key: 'nodeId',
      listOf: (spec) => childrenNamed(spec, 'Sockets').flatMap(elementsOf),
      as: (passive) => ({ part: 'jewel', set: pair.set, place: jewelSlot(passive) }),
    }),
  ),
];

// The items of the two lists that no place told of: unworn ones, and those with another number.
const unwornFindings = (roots: Roots, held: readonly Held[]): readonly Finding[] => {
  const told = new Set(
    held.flatMap(({ items }) => (sameItem(items) ? [] : [items.mine, items.theirs])),
  );
  const listOf = (root: XmlElement): readonly XmlElement[] =>
    childrenNamed(childNamed(root, 'Items'), 'Item');
  const { pairs, isMoved } = pairedBy(listOf(roots.mine), listOf(roots.theirs), (item) =>
    attribute(item, 'id'),
  );
  const open = pairs
    .filter((pair) => !sameItem(pair))
    .map(({ mine, theirs }) => ({
      mine: mine !== null && told.has(mine) ? null : mine,
      theirs: theirs !== null && told.has(theirs) ? null : theirs,
    }));
  const formsOf = (side: 'mine' | 'theirs'): ReadonlySet<string> =>
    new Set(open.flatMap((pair) => (pair[side] === null ? [] : [formOf(bodyOf(pair[side]))])));
  const forms = { mine: formsOf('mine'), theirs: formsOf('theirs') };
  const isRenumbered = (item: XmlElement | null): boolean => {
    const form = item === null ? '' : formOf(bodyOf(item));
    return forms.mine.has(form) && forms.theirs.has(form);
  };
  return [
    ...open.flatMap((pair) => {
      const id = attribute(pair.mine ?? pair.theirs ?? bare(''), 'id');
      const place = `not worn, item ${id}`;
      const left = {
        mine: isRenumbered(pair.mine) ? null : pair.mine,
        theirs: isRenumbered(pair.theirs) ? null : pair.theirs,
      };
      return [
        ...(isRenumbered(pair.mine) ? [{ element: `${ITEM}@id`, where: place }] : []),
        ...itemFindings(roots.game, left, { part: 'item', set: null, place }),
      ];
    }),
    ...(isMoved ? [inOtherOrder(ITEM, '')] : []),
  ];
};

const SET_WORDS = {
  weaponSet: 'weapon set in use',
  useSecondWeaponSet: 'second weapon set in use',
} as const;

// What an item set holds beside its slots.
const setRest = (
  pair: Both<XmlElement>,
  set: InSet,
  trees: Both<XmlElement>,
): readonly Finding[] => {
  const path = 'Items/ItemSet';
  const as = { part: 'item', set } as const;
  const runes = pairedBy(
    childrenNamed(pair.mine, 'RuneSlot'),
    childrenNamed(pair.theirs, 'RuneSlot'),
    (rune) => attribute(rune, 'slotName'),
  );
  // PoB writes one such entry for each socket the tree takes, so the passive told of an entry without a link.
  const taken = takenOnce(trees);
  const links = pairedBy(
    childrenNamed(pair.mine, 'SocketIdURL'),
    childrenNamed(pair.theirs, 'SocketIdURL'),
    (link) => attribute(link, 'nodeId'),
  );
  const isTold = (link: XmlElement): boolean =>
    attribute(link, 'itemPbURL') === '' && taken.has(attribute(link, 'nodeId'));
  const compare = (name: string, one: Either<XmlElement>): readonly Finding[] => {
    const where = attribute(
      one.mine ?? one.theirs ?? bare(''),
      name === 'RuneSlot' ? 'slotName' : 'name',
    );
    if (!isBoth(one)) {
      const only = one.mine ?? one.theirs;
      return only !== null && isTold(only) ? [] : [{ element: `${path}/${name}`, where }];
    }
    return [
      ...namedAttributes(one, { runeName: 'rune' }, { ...as, place: where }),
      ...unnamedIn({ ...one, path: `${path}/${name}`, where }, { attributes: ['runeName'] }),
    ];
  };
  return [
    ...namedAttributes(pair, SET_WORDS, { ...as, place: '' }),
    ...runes.pairs.flatMap((one) => compare('RuneSlot', one)),
    ...links.pairs.flatMap((one) => compare('SocketIdURL', one)),
    ...(runes.isMoved ? [inOtherOrder(`${path}/RuneSlot`, set.title)] : []),
    ...(links.isMoved ? [inOtherOrder(`${path}/SocketIdURL`, set.title)] : []),
    ...unnamedIn(
      { ...pair, path, where: set.title },
      {
        attributes: ['id', 'title', ...Object.keys(SET_WORDS)],
        children: ['Slot', 'RuneSlot', 'SocketIdURL'],
      },
    ),
  ];
};

const emptyTree = (): XmlElement => bare('Spec');

/** What differs in the items, the jewels of the trees included. */
export const wornFindings = (roots: Roots): readonly Finding[] => {
  const held = placesIn(roots);
  const active = pairedSets(roots, SET_KINDS.tree).find(({ set }) => set.active === 'yes');
  const trees = { mine: active?.mine ?? emptyTree(), theirs: active?.theirs ?? emptyTree() };
  return [
    ...held.flatMap(({ findings }) => findings),
    ...pairedSets(roots, SET_KINDS.items).flatMap((pair) =>
      isBoth(pair) ? setRest(pair, pair.set, trees) : [],
    ),
    ...unwornFindings(roots, held),
  ];
};
