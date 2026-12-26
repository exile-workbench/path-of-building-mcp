// What each modifier of a PoE2 waystone means to a build (S41 R38), as data: what is set in PoB for it, or that nothing can be.
// The wordings are those of EE2's stats table (`vendor/ee2/renderer/public/data/en/stats.ndjson`, `fromAreaMods`), a number written as #.
// A test holds the table against that file, so a modifier of a new league turns red there.

/** One thing a wording sets, with the rolls still open. A percent is the first roll. */
export type OpenEffect =
  /** A line of PoB's custom modifiers: # is the first roll, +# the same with its sign. */
  | { readonly kind: 'line'; readonly text: string }
  /** A yes/no option of PoB's config tab, by its variable name, and a line for what the option alone leaves out. */
  | { readonly kind: 'condition'; readonly option: string; readonly line?: string }
  /** A curse on the player, by its name. */
  | { readonly kind: 'curse'; readonly curse: string }
  /** So many % of everything the enemy's hit deals, once more as this type: PoB's own options are absolute. */
  | { readonly kind: 'extra'; readonly type: 'Lightning' | 'Cold' | 'Fire' | 'Chaos' }
  /** Added to what the enemy's hit penetrates of all three elemental resistances. */
  | { readonly kind: 'penetration' }
  /** No damage for the first roll of seconds out of every second roll. */
  | { readonly kind: 'pause' };

type Row = { readonly wording: string; readonly sets: OpenEffect };

/**
 * What PoB counts. Assumed, for the line alone does not say it:
 * - a curse is on the player, at level 1: PoB's own level for a line that names none. A higher one costs more, so its figures
 *   are a lower bound;
 * - the player stands on the patch of ground, with PoB's own size of the ailment of the ground: a shock of 20 %
 *   (`BaseShockMagnitude`), of which its option counts 15 (`ConfigOptions.lua`), and a chill of 30 %, which its option counts whole;
 * - no damage for 3 seconds of 10 is 30 % less damage over time.
 */
const COUNTED: readonly Row[] = [
  {
    wording: '#% Monster Elemental Resistances',
    sets: { kind: 'line', text: 'Nearby enemies have +#% to all elemental resistances' },
  },
  {
    wording: '#% increased Monster Damage',
    sets: { kind: 'line', text: 'Nearby enemies deal #% increased damage' },
  },
  {
    wording: '#% more effect of Curses on Monsters',
    sets: { kind: 'line', text: '#% more effect of your curses' },
  },
  {
    wording: '#% less effect of Curses on Monsters',
    sets: { kind: 'line', text: '#% less effect of your curses' },
  },
  {
    wording: '#% maximum Player Resistances',
    sets: { kind: 'line', text: '+#% to all maximum resistances' },
  },
  {
    wording: 'Area has patches of Chilled Ground',
    sets: { kind: 'condition', option: 'conditionChilled' },
  },
  {
    wording: 'Area has patches of Shocked Ground',
    sets: { kind: 'condition', option: 'conditionShocked', line: '5% increased damage taken' },
  },
  {
    wording: 'Monster Damage Penetrates #% Elemental Resistances',
    sets: { kind: 'penetration' },
  },
  {
    wording: 'Monsters deal #% of Damage as Extra Chaos',
    sets: { kind: 'extra', type: 'Chaos' },
  },
  { wording: 'Monsters deal #% of Damage as Extra Cold', sets: { kind: 'extra', type: 'Cold' } },
  { wording: 'Monsters deal #% of Damage as Extra Fire', sets: { kind: 'extra', type: 'Fire' } },
  {
    wording: 'Monsters deal #% of Damage as Extra Lightning',
    sets: { kind: 'extra', type: 'Lightning' },
  },
  {
    wording: 'Monsters have #% Critical Damage Bonus',
    sets: { kind: 'line', text: 'Nearby enemies have +#% to critical damage bonus' },
  },
  {
    // The game's own wording of the one above, on a copied item. EE2's table does not have it.
    wording: '#% to Monster Critical Damage Bonus',
    sets: { kind: 'line', text: 'Nearby enemies have +#% to critical damage bonus' },
  },
  {
    wording: 'Monsters have #% increased Accuracy Rating',
    sets: { kind: 'line', text: 'Nearby enemies have #% increased accuracy rating' },
  },
  {
    wording: 'Monsters have #% reduced Accuracy Rating',
    sets: { kind: 'line', text: 'Nearby enemies have #% reduced accuracy rating' },
  },
  {
    wording: 'Monsters have #% increased Critical Hit Chance',
    sets: { kind: 'line', text: 'Nearby enemies have #% increased critical hit chance' },
  },
  {
    wording: 'Monsters have #% reduced Critical Hit Chance',
    sets: { kind: 'line', text: 'Nearby enemies have #% reduced critical hit chance' },
  },
  {
    // PoB has no wording for it on the enemy. Less of the player's own bonus is the same product.
    wording: 'Monsters take #% reduced Extra Damage from Critical Hits',
    sets: { kind: 'line', text: '#% less critical damage bonus' },
  },
  {
    wording: 'Monsters take #% increased Extra Damage from Critical Hits',
    sets: { kind: 'line', text: '#% more critical damage bonus' },
  },
  {
    wording: 'Players and their Minions deal no damage for # out of every # seconds',
    sets: { kind: 'pause' },
  },
  {
    wording: 'Players are periodically Cursed with Elemental Weakness',
    sets: { kind: 'curse', curse: 'Elemental Weakness' },
  },
  {
    wording: 'Players are periodically Cursed with Enfeeble',
    sets: { kind: 'curse', curse: 'Enfeeble' },
  },
  {
    wording: 'Players are periodically Cursed with Temporal Chains',
    sets: { kind: 'curse', curse: 'Temporal Chains' },
  },
  {
    wording: 'Players have #% more Recovery Rate of Life and Energy Shield',
    sets: { kind: 'line', text: '#% more recovery rate of life and energy shield' },
  },
  {
    wording: 'Players have #% less Recovery Rate of Life and Energy Shield',
    sets: { kind: 'line', text: '#% less recovery rate of life and energy shield' },
  },
] as const;

/** Dangerous, and no figure of PoB shows it: each group says why. */
const NOT_MEASURED: readonly string[] = [
  // PoB counts no life and no energy shield of the enemy in the damage of a skill.
  '#% more Monster Life',
  '#% less Monster Life',
  'Monsters gain #% of maximum Life as Extra maximum Energy Shield',
  // The game does not say how much armour or evasion it is.
  'Monsters are Armoured',
  'Monsters are Evasive',
  // PoB has the state and no loss from it: a burn, a poison or a bleed of the player moves no figure of the answer.
  'Area has patches of Ignited Ground',
  'Monsters have #% chance to Poison on Hit',
  'Monsters have #% chance to inflict Bleeding on Hit',
  'Monster have #% increased Elemental Ailment Application',
  'Monster have #% reduced Elemental Ailment Application',
  // PoB counts hits and not how fast they come, so the hits survived stay the same.
  'Monsters have #% increased Attack, Cast and Movement Speed',
  'Monsters have #% reduced Attack, Cast and Movement Speed',
  'Monsters fire # additional Projectiles',
  'Players and Monsters fire # additional Projectiles',
  'Players fire # additional Projectiles',
  'Monsters have #% increased Area of Effect',
  'Monsters have #% reduced Area of Effect',
  // PoB reads a line for it and no number comes of it: how long control lasts, how often a flask fills.
  'Monsters have #% increased Ailment Threshold',
  'Monsters have #% increased Stun Threshold',
  'Monsters have #% increased Stun Buildup',
  'Players gain #% increased Flask Charges',
  'Players gain #% reduced Flask Charges',
  // PoB counts the cooldown of the main skill alone, and a dash or a guard has one too.
  'Players have #% more Cooldown Recovery Rate',
  'Players have #% less Cooldown Recovery Rate',
  // How many skills were used recently is not known.
  "Players have #% more Movement and Skill Speed for each time they've used a Skill Recently",
  "Players have #% less Movement and Skill Speed for each time they've used a Skill Recently",
  // PoB has nothing for it.
  'Area has patches of Mana Siphoning Ground',
  'Monsters Break Armour equal to #% of Physical Damage dealt',
  'Monsters have #% chance to steal Power, Frenzy and Endurance charges on Hit',
  'Monsters steal Power, Frenzy and Endurance charges on Hit',
  'Monsters inflict # Grasping Vines on Hit',
  'Monsters inflict # Grasping Vine on Hit',
  'Players are Marked for Death for # seconds\nafter killing a Rare or Unique monster',
  'Players are Marked for Death for # second\nafter killing a Rare or Unique monster',
  'Natural Rare Monsters in Area Eat the Souls of slain Monsters in their Presence',
  'Natural Rare Monsters in Area have # extra Abyssal Modifiers',
  'Natural Rare Monsters in Area have # extra Abyssal Modifier',
  'Rare Monsters have # additional Modifiers',
  'Rare Monsters in your Maps have # additional Modifiers',
  'Rare Monsters have # additional Modifier',
  'Rare Monsters in your Maps have # additional Modifier',
  'Abyssal Monsters have increased Difficulty and Reward for each closed Pit',
  'Abyssal Monsters in Map have increased Difficulty and Reward for each closed Pit',
] as const;

/** No danger by itself: rarity, more packs, extra content. */
const LOOT: readonly string[] = [
  '# additional Rare Monsters are spawned from Abysses',
  '# additional Rare Monsters are spawned from Abysses in Map',
  '#% increased Magic Pack Size',
  '#% reduced Magic Pack Size',
  '#% increased Pack Size',
  '#% reduced Pack Size',
  '#% increased Pack Size in Map',
  '#% reduced Pack Size in Map',
  '#% increased Quantity of Items found',
  '#% reduced Quantity of Items found',
  '#% increased Quantity of Items found in Map',
  '#% reduced Quantity of Items found in Map',
  '#% increased Quantity of Waystones found',
  '#% increased Quantity of Waystones found in Map',
  '#% increased amount of Magic Chests',
  '#% reduced amount of Magic Chests',
  '#% increased amount of Rare Chests',
  '#% reduced amount of Rare Chests',
  '#% increased number of Monster Packs',
  '#% reduced number of Monster Packs',
  '#% increased number of Monster Packs in your Maps',
  '#% reduced number of Monster Packs in your Maps',
  'Abyss Cracks have #% chance to spawn all Monsters as at least Magic',
  'Abyss Cracks spawn all Monsters as at least Magic',
  'Abyss Pits have #% chance to spawn all Monsters as at least Magic',
  'Abyss Pits spawn all Monsters as at least Magic',
  'Abyss Pits in Map are #% less likely to have no Rewards',
  'Abyss Pits in Area are #% less likely to have no Rewards',
  'Abyss Pits in Map always have Rewards',
  'Abyss Pits in Area always have Rewards',
  'Abyss Pits in Map are twice as likely to have Rewards',
  'Abyss Pits in Area are twice as likely to have Rewards',
  'Abyssal Monsters grant #% increased Experience',
  'Abyssal Monsters grant #% reduced Experience',
  'Abyss Monsters in your Maps grant #% increased Experience',
  'Abyss monsters in your Maps grant #% reduced Experience',
  'Abysses spawn #% increased Monsters',
  'Abysses spawn #% reduced Monsters',
  'Abysses in Map spawn #% increased Monsters',
  'Abysses in Map spawn #% reduced Monsters',
  'Abysses lead to an Abyssal Boss',
  'Abysses lead to an Abyssal Depths',
  'Area contains # additional packs of Beasts',
  'Area contains # additional packs of Bramble Monsters',
  'Area contains # additional packs of Ezomyte Monsters',
  'Area contains # additional packs of Faridun Monsters',
  'Area contains # additional packs of Iron Guards',
  'Area contains # additional packs of Plagued Monsters',
  'Area contains # additional packs of Transcended Monsters',
  'Area contains # additional packs of Undead',
  'Area contains # additional packs of Vaal Monsters',
  'Area contains # additional Incubator Queens',
  'Area contains an additional Incubator Queen',
  'Area contains # additional Magic Chests',
  'Area contains an additional Magic Chest',
  'Map contains # additional Rare Chests',
  'Area contains # additional Rare Chests',
  'Your Maps contain # additional Rare Chests',
  'Map contains an additional Rare Chest',
  'Area contains an additional Rare Chest',
  'Your Maps contain an additional Rare Chest',
  '#% increased Magic Monsters',
  'Map has #% increased Magic Monsters',
  '#% increased Rare Monsters',
  'Map has #% increased number of Rare Monsters',
  'Map is overrun by the Abyssal',
  'Area is overrun by the Abyssal',
  'Players steal the Eaten Souls of Slain Rare Monsters in Area',
  'Map contains # additional Essences',
  'Area contains # additional Essences',
  'Your Maps contain # additional Essences',
  'Map contains an additional Essence',
  'Area contains an additional Essence',
  'Your Maps contain an additional Essence',
  'Map contains # additional Shrines',
  'Area contains # additional Shrines',
  'Your Maps contain # additional Shrines',
  'Map contains an additional Shrine',
  'Area contains an additional Shrine',
  'Your Maps contain an additional Shrine',
  'Map contains # additional Strongboxes',
  'Area contains # additional Strongboxes',
  'Your Maps contain # additional Strongboxes',
  'Map contains an additional Strongbox',
  'Area contains an additional Strongbox',
  'Your Maps contain an additional Strongbox',
  '#% increased Experience gain',
  '#% increased Experience gain in Map',
  '#% increased Experience gain in your Maps',
  '#% reduced Experience gain in Map',
  '#% reduced Experience gain in your Maps',
  '#% increased Gold found in Map',
  '#% increased Gold found in your Maps',
  '#% increased Gold found in this Area',
  '#% reduced Gold found in Map',
  '#% reduced Gold found in your Maps',
  '#% reduced Gold found in this Area',
  '#% increased Rarity of Items found',
  '#% increased Rarity of Items found in Map',
  '#% reduced Rarity of Items found',
  '#% reduced Rarity of Items found in Map',
  'Map contains # additional Abysses',
  'Area contains # additional Abysses',
  'Map contains an additional Abyss',
  'Area contains an additional Abyss',
] as const;

export type Treatment =
  { readonly kind: 'loot' | 'not-measured' } | { readonly kind: 'sets'; readonly sets: OpenEffect };

/** What the table says of a wording, null when it has no row for it. */
export const treatmentOf = (wording: string): Treatment | null => {
  const row = COUNTED.find((each) => each.wording === wording);
  if (row !== undefined) {
    return { kind: 'sets', sets: row.sets };
  }
  if (NOT_MEASURED.includes(wording)) {
    return { kind: 'not-measured' };
  }
  return LOOT.includes(wording) ? { kind: 'loot' } : null;
};

/** Every wording the table has a row for. */
export const wordings = (): readonly string[] => [
  ...COUNTED.map(({ wording }) => wording),
  ...NOT_MEASURED,
  ...LOOT,
];
