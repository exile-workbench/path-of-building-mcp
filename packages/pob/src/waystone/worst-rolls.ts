// Every modifier of a PoE2 waystone PoB counts against a build, at its highest roll, with the words the game's stash search finds it by (S41 R39): WORST_ROLLS, DANGERS_WITHOUT_NUMBER.
// The rolls are the ends of the ranges of PoE2 1.0.0.5.3 as poe2.re's data has them, read on 24.12.2026:
// data.poe.re/generated/poe2/1.0.0.5.3/waystone/Generated.Waystone.ENGLISH.json. `deal no damage` is not in it: EE2's data
// has it, with fixed numbers. A test holds the list against the table, so a modifier the table counts and this list lacks
// turns red.

export type WorstRoll = {
  /** As a copy has them. One modifier may be two lines. */
  readonly lines: readonly [string, ...string[]];
  /** Stands in the visible text of this modifier and of no other one of a waystone, whatever its roll. */
  readonly search: string;
};

export const WORST_ROLLS: readonly WorstRoll[] = [
  { lines: ['Monsters deal 24% of Damage as Extra Chaos'], search: 'Damage as Extra Chaos' },
  { lines: ['Monsters deal 24% of Damage as Extra Cold'], search: 'Damage as Extra Cold' },
  { lines: ['Monsters deal 24% of Damage as Extra Fire'], search: 'Damage as Extra Fire' },
  {
    lines: ['Monsters deal 24% of Damage as Extra Lightning'],
    search: 'Damage as Extra Lightning',
  },
  { lines: ['24% increased Monster Damage'], search: 'increased Monster Damage' },
  {
    lines: ['Monster Damage Penetrates 16% Elemental Resistances'],
    search: 'Damage Penetrates',
  },
  {
    lines: [
      'Monsters have 300% increased Critical Hit Chance',
      '+30% to Monster Critical Damage Bonus',
    ],
    search: 'increased Critical Hit',
  },
  { lines: ['Monsters have 50% increased Accuracy Rating'], search: 'increased Accuracy' },
  { lines: ['-10% maximum Player Resistances'], search: 'maximum Player Resistances' },
  {
    lines: ['Players have 40% less Recovery Rate of Life and Energy Shield'],
    search: 'less Recovery Rate of Life',
  },
  {
    lines: ['Players are periodically Cursed with Elemental Weakness'],
    search: 'with Elemental Weakness',
  },
  { lines: ['Players are periodically Cursed with Enfeeble'], search: 'with Enfeeble' },
  {
    lines: ['Players are periodically Cursed with Temporal Chains'],
    search: 'with Temporal Chains',
  },
  { lines: ['Area has patches of Chilled Ground'], search: 'Chilled Ground' },
  { lines: ['Area has patches of Shocked Ground'], search: 'Shocked Ground' },
  {
    lines: ['Players and their Minions deal no damage for 3 out of every 10 seconds'],
    search: 'deal no damage',
  },
  { lines: ['+40% Monster Elemental Resistances'], search: 'Monster Elemental Resistances' },
  {
    lines: ['Monsters take 30% reduced Extra Damage from Critical Hits'],
    search: 'reduced Extra Damage',
  },
  { lines: ['50% less effect of Curses on Monsters'], search: 'less effect of Curses' },
] as const;

/** The dangers no figure of PoB shows: the table's stats without a number, the two thresholds counted as the one modifier they are. */
export const DANGERS_WITHOUT_NUMBER = 25;
