// How a PoE1 slot is searched (S42 R5): PoB's base types, the site's category and the category's key in PoB's `QueryMods.lua`.
import { meleeRows, NO_LINES, ROWS_OF_BOTH, type SlotTable } from './slots-poe2.ts';

export const slotsPoe1 = (): SlotTable => ({
  rows: {
    ...ROWS_OF_BOTH,
    ...meleeRows('Handed'),
    // The site has a category of its own for these two, PoB weighs them with their plain kind.
    'Rune Dagger': {
      ...ROWS_OF_BOTH.Dagger,
      types: ['Dagger: Rune Dagger'],
      category: 'weapon.runedagger',
    },
    Warstaff: {
      ...ROWS_OF_BOTH.Staff,
      types: ['Staff: Warstaff'],
      category: 'weapon.warstaff',
    },
    Shield: { slots: ['Weapon 2'], category: 'armour.shield', queryModsKey: 'Shield' },
    Sceptre: { ...ROWS_OF_BOTH.Claw, category: 'weapon.sceptre', queryModsKey: 'Sceptre' },
    Wand: { ...ROWS_OF_BOTH.Claw, category: 'weapon.wand', queryModsKey: 'Wand' },
    'Fishing Rod': {
      slots: ['Weapon 1'],
      hand: 'two',
      category: 'weapon.rod',
      queryModsKey: 'FishingRod',
    },
    Jewel: { slots: ['Jewel'], category: 'jewel', queryModsKey: 'BaseJewel' },
    'Jewel: Abyss': {
      slots: ['Jewel', 'Abyssal Socket'],
      category: 'jewel.abyss',
      queryModsKey: 'AbyssJewel',
    },
    // No record in this repo holds a category of the site for one kind of flask: the weights alone choose the kind.
    'Flask: Life': { slots: ['Flask'], category: 'flask', queryModsKey: 'LifeFlask' },
    'Flask: Mana': { slots: ['Flask'], category: 'flask', queryModsKey: 'ManaFlask' },
    'Flask: Utility': { slots: ['Flask'], category: 'flask', queryModsKey: 'Flask' },
  },
  refused: {
    'Flask: Hybrid': NO_LINES,
    Tincture: NO_LINES,
    'Jewel: Cluster': NO_LINES,
    'Jewel: Timeless': NO_LINES,
    'Jewel: Charm': NO_LINES,
    'Jewel: Blightcore': NO_LINES,
    Graft: NO_LINES,
    Viscera: NO_LINES,
  },
});
