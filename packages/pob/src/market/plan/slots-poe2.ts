// How a PoE2 slot is searched: PoB's base types, the site's category and the category's key in PoB's `QueryMods.lua`. The rows both games have stand here too.
import type { AtLeastOne } from '../types.ts';

/** One row of the slot table, under the name a caller asks for it by. */
export type TypeRow = {
  /** PoB's base types, when they are not the row's own name. A type without its subtype stands for every subtype no other row names. */
  readonly types?: AtLeastOne<string>;
  /** PoB's slots it goes into: 'Weapon 1' and 'Weapon 2' for every weapon set, a slot without its number where all are alike. */
  readonly slots: readonly string[];
  /** A weapon's hands. Absent for everything else. */
  readonly hand?: 'one' | 'two';
  readonly category: string;
  readonly queryModsKey: string;
};

export type SlotTable = {
  readonly rows: Readonly<Record<string, TypeRow>>;
  /** PoB's base types no search is made for, with the reason. */
  readonly refused: Readonly<Record<string, string>>;
};

export const NO_LINES = "PoB's QueryMods.lua lists no lines for it, so it cannot be weighed";

type NameOfBoth =
  | 'Helmet'
  | 'Body Armour'
  | 'Gloves'
  | 'Boots'
  | 'Amulet'
  | 'Ring'
  | 'Belt'
  | 'Quiver'
  | 'Bow'
  | 'Staff'
  | 'Claw'
  | 'Dagger';

export const ROWS_OF_BOTH: Readonly<Record<NameOfBoth, TypeRow>> = {
  Helmet: { slots: ['Helmet'], category: 'armour.helmet', queryModsKey: 'Helmet' },
  'Body Armour': { slots: ['Body Armour'], category: 'armour.chest', queryModsKey: 'Chest' },
  Gloves: { slots: ['Gloves'], category: 'armour.gloves', queryModsKey: 'Gloves' },
  Boots: { slots: ['Boots'], category: 'armour.boots', queryModsKey: 'Boots' },
  Amulet: { slots: ['Amulet'], category: 'accessory.amulet', queryModsKey: 'Amulet' },
  Ring: { slots: ['Ring'], category: 'accessory.ring', queryModsKey: 'Ring' },
  Belt: { slots: ['Belt'], category: 'accessory.belt', queryModsKey: 'Belt' },
  Quiver: { slots: ['Weapon 2'], category: 'armour.quiver', queryModsKey: 'Quiver' },
  Bow: { slots: ['Weapon 1'], hand: 'two', category: 'weapon.bow', queryModsKey: 'Bow' },
  Staff: { slots: ['Weapon 1'], hand: 'two', category: 'weapon.staff', queryModsKey: 'Staff' },
  Claw: {
    slots: ['Weapon 1', 'Weapon 2'],
    hand: 'one',
    category: 'weapon.claw',
    queryModsKey: 'Claw',
  },
  Dagger: {
    slots: ['Weapon 1', 'Weapon 2'],
    hand: 'one',
    category: 'weapon.dagger',
    queryModsKey: 'Dagger',
  },
} as const;

/** The axes, maces and swords: PoB writes 'One Hand Axe' in PoE2 and 'One Handed Axe' in PoE1. */
export const meleeRows = (word: 'Hand' | 'Handed'): SlotTable['rows'] => {
  const rows = ['Axe', 'Mace', 'Sword'].flatMap((name): [string, TypeRow][] => [
    [
      `One ${word} ${name}`,
      {
        slots: ['Weapon 1', 'Weapon 2'],
        hand: 'one',
        category: `weapon.one${name.toLowerCase()}`,
        queryModsKey: `1H${name}`,
      },
    ],
    [
      `Two ${word} ${name}`,
      {
        slots: ['Weapon 1'],
        hand: 'two',
        category: `weapon.two${name.toLowerCase()}`,
        queryModsKey: `2H${name}`,
      },
    ],
  ]);
  return Object.fromEntries(rows);
};

/** What PoB lets no Squire hold: he takes a shield or a melee weapon that is no talisman (`itemLib.canEquipMinionWeapon`). */
export const NOT_FOR_SQUIRE: readonly string[] = [
  ...['Bow', 'Crossbow', 'Staff', 'Wand', 'Sceptre', 'Trap', 'Talisman'],
  ...['Quiver', 'Focus'],
] as const;

/** The weapons PoE2 alone has, or that go by rules of their own here. */
const weaponRows = (): SlotTable['rows'] => ({
  Sceptre: {
    slots: ['Weapon 1', 'Weapon 2'],
    hand: 'one',
    category: 'weapon.sceptre',
    queryModsKey: 'Sceptre',
  },
  Wand: { slots: ['Weapon 1'], hand: 'one', category: 'weapon.wand', queryModsKey: 'Wand' },
  Spear: { slots: ['Weapon 1'], hand: 'one', category: 'weapon.spear', queryModsKey: 'Spear' },
  Flail: {
    slots: ['Weapon 1', 'Weapon 2'],
    hand: 'one',
    category: 'weapon.flail',
    queryModsKey: 'Flail',
  },
  Quarterstaff: {
    slots: ['Weapon 1'],
    hand: 'two',
    category: 'weapon.warstaff',
    queryModsKey: 'Quarterstaff',
  },
  Crossbow: {
    slots: ['Weapon 1'],
    hand: 'two',
    category: 'weapon.crossbow',
    queryModsKey: 'Crossbow',
  },
  Talisman: {
    slots: ['Weapon 1'],
    hand: 'two',
    category: 'weapon.talisman',
    queryModsKey: 'Talisman',
  },
  Trap: { slots: ['Weapon 1'], hand: 'two', category: 'weapon.trap', queryModsKey: 'Trap' },
});

export const slotsPoe2 = (): SlotTable => ({
  rows: {
    ...ROWS_OF_BOTH,
    ...meleeRows('Hand'),
    ...weaponRows(),
    'Tower Shield': {
      slots: ['Weapon 2'],
      category: 'armour.towershield',
      queryModsKey: 'TowerShield',
    },
    Targe: {
      slots: ['Weapon 2'],
      category: 'armour.targe',
      queryModsKey: 'Targe',
    },
    'Crest Shield': {
      slots: ['Weapon 2'],
      category: 'armour.crestshield',
      queryModsKey: 'CrestShield',
    },
    Buckler: {
      slots: ['Weapon 2'],
      category: 'armour.buckler',
      queryModsKey: 'Buckler',
    },
    Focus: { slots: ['Weapon 2'], category: 'armour.focus', queryModsKey: 'Focus' },
    Jewel: { slots: ['Jewel', 'Jewel Socket'], category: 'jewel', queryModsKey: 'BaseJewel' },
    'Jewel: Radius': {
      slots: ['Jewel', 'Jewel Socket'],
      category: 'jewel',
      queryModsKey: 'RadiusJewel',
    },
    'Flask: Life': { slots: ['Flask 1'], category: 'flask.life', queryModsKey: 'LifeFlask' },
    'Flask: Mana': { slots: ['Flask 2'], category: 'flask.mana', queryModsKey: 'ManaFlask' },
    Charm: { slots: ['Charm'], category: 'flask.charm', queryModsKey: 'Charm' },
  },
  refused: {
    'Fishing Rod': NO_LINES,
    'Jewel: Timeless': NO_LINES,
    "Prospero's Coin": NO_LINES,
    'Transcendent Limb: Transcendent Arm': NO_LINES,
    'Transcendent Limb: Transcendent Leg': NO_LINES,
  },
});
