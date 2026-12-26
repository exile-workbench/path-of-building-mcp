// What a build holds that has a price: each item once, its runes and anoint beside it, every gem, and by which name each is asked for.
import type { Game } from '@exile-workbench/contracts';
import type { ItemUse } from '../../engine/item-parts.ts';
import type { EquippedItem, Gem, SkillGroup } from '../../engine/protocol.ts';
import type { ItemPrice, KnownPrice, NotPriced } from '../types.ts';
import type { NamedAsk } from './by-name.ts';
import { isUnique } from './read-lines.ts';

/** An item of the build, one entry for equal texts. */
export type WornItem = {
  readonly item: EquippedItem;
  /** For example `Ring 1: Rune Loop, Gold Ring`. */
  readonly name: string;
  /** How many of it the build holds. One in both weapon sets is one. */
  readonly copies: number;
  readonly runes: readonly { readonly name: string; readonly copies: number }[];
  /** The notables it is anointed with. */
  readonly anoints: readonly string[];
};

export type BuildGem = {
  readonly gem: Gem;
  /** For example `Fireball level 19, quality 20, group 1`. */
  readonly name: string;
  /** What grants the skill, null for the player's own gem. */
  readonly grantedBy: string | null;
};

/** Worn in a way that counts for nothing: the build's numbers are without it. */
const IDLE: readonly ItemUse[] = ['disabled', 'over-limit', 'no-slot'] as const;

const SWAP = / Swap$/u;
/** Their price is most of the build's, so they are searched before the searches run out. */
const FIRST = /^(?:Squire )?(?:Body Armour|Weapon)/u;

const count = (names: readonly string[]): WornItem['runes'] =>
  [...Map.groupBy(names, (name) => name)].map(([name, same]) => ({ name, copies: same.length }));

const ANOINT = /^Allocates (?<notable>.+)$/u;

const anointsOf = ({ lines }: EquippedItem): readonly string[] =>
  lines.flatMap(({ text, section }) => {
    const notable = section === 'enchant' ? ANOINT.exec(text)?.groups?.['notable'] : undefined;
    return notable === undefined ? [] : [notable];
  });

const runesOf = ({ sockets }: EquippedItem): readonly string[] =>
  sockets.flatMap((socket) => ('rune' in socket && socket.rune !== null ? [socket.rune] : []));

/**
 * Body and weapons first, the rest in PoB's order. Equal texts are one entry: in `Weapon 1` and `Weapon 1 Swap` it is
 * one weapon used in both sets, in two rings or two sockets it is two copies.
 */
export const wornItems = (items: readonly EquippedItem[]): readonly WornItem[] => {
  const entries = [...Map.groupBy(items, ({ id }) => id)].flatMap(([, same]): WornItem[] => {
    const [item] = same;
    if (item === undefined) {
      return [];
    }
    const slots = same.map(({ slot }) => slot).join(' and ');
    const called = [item.name, item.base].filter((part) => part !== '').join(', ');
    return [
      {
        item,
        name: `${slots}: ${called}${same.every(({ use }) => IDLE.includes(use)) ? ' (it gives nothing in this build)' : ''}`,
        copies: new Set(same.map(({ slot }) => slot.replace(SWAP, ''))).size,
        runes: count(runesOf(item)),
        anoints: anointsOf(item),
      },
    ];
  });
  const isFirst = ({ item }: WornItem): boolean => FIRST.test(item.slot);
  return [...entries.filter(isFirst), ...entries.filter((entry) => !isFirst(entry))];
};

const gemName = ({ name, level, quality, enabled }: Gem, group: number): string =>
  [
    `${name === '' ? 'a gem with no name' : name} level ${String(level)}`,
    ...(quality === 0 ? [] : [`quality ${String(quality)}`]),
    ...(enabled ? [] : ['switched off']),
    `group ${String(group)}`,
  ].join(', ');

/** Every gem of the active skill set, the switched-off ones too. PoB's `count` of a gem says how often it hits, not how many there are. */
export const buildGems = (groups: readonly SkillGroup[]): readonly BuildGem[] =>
  groups.flatMap(({ gems, position, grantedBy }) =>
    gems.map((gem) => ({
      gem,
      name: gemName(gem, position),
      // A support in such a group is the player's own.
      grantedBy: gem.support ? null : grantedBy,
    })),
  );

/** It has no market price by nature. */
const neverPriced = (text: string): NotPriced => ({
  kind: 'not-priced',
  code: 'never-priced',
  text,
});

const SUPPORT = ' Support';
/** Only a corrupted gem goes past either. */
const HIGHEST_PLAIN = 20;

const UNCUT_SKILL = 'Uncut Skill Gem';
const UNCUT_SPIRIT = 'Uncut Spirit Gem';

const uncutAsk = (name: string, level: number): NamedAsk => ({
  key: `gem ${name} ${String(level)}`,
  kind: 'good',
  name,
  level,
});

/** What a gem is asked for by, the first one its price. Empty for one that is never asked. */
export const gemAsks = (
  { gem: { name, support, level, quality }, grantedBy }: BuildGem,
  game: Game,
): readonly NamedAsk[] => {
  if (grantedBy !== null || name === '') {
    return [];
  }
  if (game === 'poe2') {
    return support
      ? [{ key: `gem ${name}`, kind: 'good', name }]
      : [uncutAsk(UNCUT_SKILL, level), uncutAsk(UNCUT_SPIRIT, level)];
  }
  // PoB 1 leaves the last word of a support's name out, the market does not.
  const called = support && !name.endsWith(SUPPORT) ? `${name}${SUPPORT}` : name;
  const corrupted = level > HIGHEST_PLAIN || quality > HIGHEST_PLAIN;
  const key = `gem ${called} ${String(level)}/${String(quality)}`;
  return [{ key, kind: 'gem', name: called, level, quality, corrupted }];
};

/** What an item and its runes are asked for by at no search. A rare is asked by its lines, so not here. */
export const itemAsks = ({ item, runes }: WornItem): readonly NamedAsk[] => [
  ...(isUnique(item) ? [{ key: `item ${item.id}`, kind: 'unique', item } as const] : []),
  ...runes.map(({ name }) => ({ key: `rune ${name}`, kind: 'good', name }) as const),
];

/** A unique's price by its name. PoE1's lines do not say which copies they are of. */
export const namedItemPrice = ({ item }: WornItem, price: ItemPrice): ItemPrice =>
  price.kind === 'priced' && price.copies === undefined && item.states.includes('corrupted')
    ? {
        ...price,
        warnings: [...price.warnings, 'it is corrupted, and a price by name does not look at that'],
      }
    : price;

const calculated = (
  uncut: KnownPrice,
  level: number,
  spirit: ItemPrice | undefined,
): KnownPrice => ({
  ...uncut,
  certainty: { kind: 'calculated', from: `${UNCUT_SKILL} (Level ${String(level)})` },
  warnings: [
    ...uncut.warnings,
    'its quality and its support sockets are not counted',
    ...(spirit?.kind === 'priced'
      ? [
          `if it is a spirit gem it costs ${String(Number(spirit.divine.toPrecision(3)))} divine, as ${UNCUT_SPIRIT} of that level`,
        ]
      : []),
  ],
});

/** The price of a gem from the prices of its asks, in their order. */
export const gemPrice = (
  { gem: { support, level }, grantedBy }: BuildGem,
  [price, spirit]: readonly ItemPrice[],
  game: Game,
): ItemPrice => {
  if (grantedBy !== null) {
    return neverPriced('a skill its item or passive grants, it is no gem to buy');
  }
  if (price === undefined) {
    return neverPriced('Path of Building gives it no name');
  }
  if (game === 'poe1') {
    return price;
  }
  if (support) {
    // The exchange's own table says which supports have a market: the module keeps no list of them.
    return price.kind === 'not-priced' && price.code === 'not-listed'
      ? neverPriced('an ordinary support, the exchange does not list it')
      : price;
  }
  if (price.kind === 'priced') {
    return calculated(price, level, spirit);
  }
  return price.code === 'not-listed'
    ? { ...price, text: `${price.text} of level ${String(level)}, what it is cut from` }
    : price;
};
