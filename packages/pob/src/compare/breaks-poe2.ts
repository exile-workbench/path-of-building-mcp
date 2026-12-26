// What counts as broken in PoE2, as data (S41 R14), the shape of that table for both games and the rows both share.
// Each output name stands in an expected file of tools/pob-corpus or, like each warning, in PoB's source at the named line.
import type { Loss } from '../measure/row.ts';

export type BreakKind = Extract<Loss, { readonly breaks: true }>['kind'];

/** What a new warning of PoB means for the row. 'said elsewhere' = another field of the row tells it with its numbers. */
type Meaning =
  | BreakKind
  /** Nothing stops working, yet a gain beside it is not what it seems. */
  | 'note'
  | 'said elsewhere';

export type WarningRule = {
  /** The whole warning without colour codes. Group 1 is what it names, absent when it names nothing. */
  readonly pattern: RegExp;
  /** A piece of PoB's source that makes it: a test finds it there. */
  readonly source: string;
  readonly meaning: Meaning;
  /** What the row prints, before the names. */
  readonly what: string;
  /** Group 1 is a list with ', ' between its entries. */
  readonly lists?: true;
  /** The output whose two ends stand beside it. */
  readonly ends?: string;
  /** The output with what one use of the main skill takes of that pool. */
  readonly cost?: string;
  /** The output with the biggest need, for an attribute (E10). */
  readonly need?: string;
  /** With an added passive it is no break: the row says how many points are spare. */
  readonly exceptAddedPassive?: true;
};

/** One way to be immune: the output and where it has to stand. */
export type Marker = {
  readonly output: string;
  /** 'full' = 100 %, 'none' = 0 % of the effect or the duration, 'on' = a flag, 'infinite' = any hit is survived. */
  readonly whole: 'full' | 'none' | 'on' | 'infinite';
};

/** Gone only when no marker is whole any more: an immunity can have a second source. */
export type Immunity = { readonly to: string; readonly markers: readonly Marker[] };

/** A pool whose unreserved part may not fall under `least`. */
type ReservedPool = {
  readonly output: string;
  readonly label: string;
  readonly least: 0 | 1;
};

export type BreakTable = {
  readonly warnings: readonly WarningRule[];
  readonly unreserved: readonly ReservedPool[];
  /** `<type>Resist`, with `Missing<type>Resist` for what it lacks to its cap. */
  readonly resistances: readonly string[];
  readonly immunities: readonly Immunity[];
};

/** PoB itself counts an ailment as harmless in these three cases (`vendor/pob2/src/Modules/CalcDefence.lua:4003`, pob1 `:3566`). */
export const ailment = (name: string, to: string): Immunity => ({
  to,
  markers: [
    { output: `${name}AvoidChance`, whole: 'full' },
    { output: `Self${name}Effect`, whole: 'none' },
    { output: `Self${name}Duration`, whole: 'none' },
  ],
});

const avoided = (name: string, to: string): Immunity => ({
  to,
  markers: [{ output: `${name}AvoidChance`, whole: 'full' }],
});

const flagged = (name: string, to: string): Immunity => ({
  to,
  markers: [{ output: `${name}Immunity`, whole: 'on' }],
});

const hit = (type: string): Immunity => ({
  to: `${type.toLowerCase()} damage`,
  markers: [{ output: `${type}MaximumHitTaken`, whole: 'infinite' }],
});

/**
 * `vendor/pob2/src/Modules/CalcDefence.lua:1943-1976`, `:2744` and pob1 `:1615-1656`, `:2214`. The ailments of both
 * games: `vendor/pob2/src/Modules/Data.lua:421-423`. Nothing in the corpus gives the hinder and the knockback flag.
 */
export const sharedImmunities = (): readonly Immunity[] => [
  ...['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'].map(hit),
  ailment('Freeze', 'freeze'),
  ailment('Chill', 'chill'),
  ailment('Ignite', 'ignite'),
  ailment('Shock', 'shock'),
  ailment('Bleed', 'bleeding'),
  ailment('Poison', 'poison'),
  avoided('Stun', 'stun'),
  avoided('Blind', 'blind'),
  avoided('Curse', 'curses'),
  avoided('Silence', 'silence'),
  avoided('Impale', 'impale'),
  avoided('InterruptStun', 'stuns that interrupt a cast'),
  flagged('CorruptedBlood', 'corrupted blood'),
  flagged('Maim', 'maim'),
  flagged('Hinder', 'hinder'),
  flagged('Knockback', 'knockback'),
];

/**
 * The warnings with one wording in both games: `vendor/pob2/src/Modules/BuildDisplayStats.lua:130-155`,
 * `vendor/pob2/src/Modules/Build.lua:1061-1063`, `:2484-2520`, and pob1 `:134-160`, `:1093-1095`, `:2487-2537`.
 */
export const SHARED_WARNINGS: readonly WarningRule[] = [
  {
    pattern: /^You do not meet the Strength requirement of (.+)$/,
    source: 'You do not meet the Strength requirement of ',
    meaning: 'requirement',
    what: 'not enough Strength for',
    ends: 'Str',
    need: 'ReqStr',
  },
  {
    pattern: /^You do not meet the Dexterity requirement of (.+)$/,
    source: 'You do not meet the Dexterity requirement of ',
    meaning: 'requirement',
    what: 'not enough Dexterity for',
    ends: 'Dex',
    need: 'ReqDex',
  },
  {
    pattern: /^You do not meet the Intelligence requirement of (.+)$/,
    source: 'You do not meet the Intelligence requirement of ',
    meaning: 'requirement',
    what: 'not enough Intelligence for',
    ends: 'Int',
    need: 'ReqInt',
  },
  {
    pattern: /^You do not have enough Accuracy for Precise Technique$/,
    source: 'You do not have enough Accuracy for Precise Technique',
    meaning: 'requirement',
    what: 'not enough accuracy: it has to be above life, which Precise Technique asks for',
  },
  {
    pattern: /^You do not have enough Life to use: (.+)$/,
    source: '["Life"] = "LifeCostWarningList"',
    meaning: 'cost',
    what: 'not enough unreserved life to pay for',
    lists: true,
    ends: 'LifeUnreserved',
    cost: 'LifeCost',
  },
  {
    pattern: /^You do not have enough (?:Energy Shield and )?Mana to use: (.+)$/,
    source: '["Mana"] = "ManaCostWarningList"',
    meaning: 'cost',
    what: 'not enough unreserved mana to pay for',
    lists: true,
    ends: 'ManaUnreserved',
    cost: 'ManaCost',
  },
  {
    pattern: /^You do not have enough Rage to use: (.+)$/,
    source: '["Rage"] = "RageCostWarningList"',
    meaning: 'cost',
    what: 'not enough rage to pay for',
    lists: true,
    cost: 'RageCost',
  },
  {
    pattern: /^You do not have enough Energy Shield to use: (.+)$/,
    source: '["Energy Shield"] = "ESCostWarningList"',
    meaning: 'cost',
    what: 'not enough energy shield to pay for',
    lists: true,
    ends: 'EnergyShield',
    cost: 'ESCost',
  },
  {
    pattern: /^You do not have enough Unreserved life% to use: (.+)$/,
    source: '["Unreserved life"] = "LifePercentCostPercentCostWarningList"',
    meaning: 'cost',
    what: 'not enough unreserved share of life (%) to pay for',
    lists: true,
    ends: 'LifeUnreservedPercent',
    cost: 'LifePercentCost',
  },
  {
    pattern: /^You do not have enough Unreserved Mana% to use: (.+)$/,
    source: '["Unreserved Mana"] = "ManaPercentCostPercentCostWarningList"',
    meaning: 'cost',
    what: 'not enough unreserved share of mana (%) to pay for',
    lists: true,
    ends: 'ManaUnreservedPercent',
    cost: 'ManaPercentCost',
  },
  {
    pattern: /^Your unreserved Life is below 1$/,
    source: 'Your unreserved Life is below 1',
    meaning: 'said elsewhere',
    what: '',
  },
  {
    pattern: /^Your unreserved Mana is negative$/,
    source: 'Your unreserved Mana is negative',
    meaning: 'said elsewhere',
    what: '',
  },
  {
    pattern: /^You are exceeding jewel limit with the jewel (.+)$/,
    source: 'You are exceeding jewel limit with the jewel ',
    meaning: 'limit',
    what: 'more jewels than allowed of',
  },
  {
    pattern: /^You have too many passive points allocated$/,
    source: 'You have too many passive points allocated',
    meaning: 'limit',
    what: 'more passive points spent than the character can have',
    exceptAddedPassive: true,
  },
  {
    pattern: /^You have too many (ascendancy|secondary ascendancy) points allocated$/,
    source: 'You have too many secondary ascendancy points allocated',
    meaning: 'limit',
    what: 'more points spent than the character can have, of the kind',
  },
  {
    pattern: /^(.+) exceeds in game limit$/,
    source: 'Ignite DPS exceeds in game limit',
    meaning: 'note',
    what: 'At the most the game allows, more of it gives nothing:',
  },
] as const;

/** `vendor/pob2/src/Modules/Build.lua:1070-1092`, `:2490-2541`, `vendor/pob2/src/Modules/BuildDisplayStats.lua:151`. */
const WARNINGS_POE2 = [
  {
    pattern: /^You do not have enough Runic Ward to use: (.+)$/,
    source: '["Runic Ward"] = "WardCostWarningList"',
    meaning: 'cost',
    what: 'not enough runic ward to pay for',
    lists: true,
    ends: 'Ward',
    cost: 'WardCost',
  },
  {
    pattern: /^You cannot pay Life costs of skills while You have Energy Shield/,
    source: 'You cannot pay Life costs of skills while You have Energy Shield',
    meaning: 'cost',
    what: 'no way to pay life costs: Eternal Life allows none while there is energy shield',
  },
  {
    pattern: /^Your unreserved Spirit is negative$/,
    source: 'Your unreserved Spirit is negative',
    meaning: 'said elsewhere',
    what: '',
  },
  {
    pattern: /^You are exceeding augment limit with: (.+)$/,
    source: 'You are exceeding augment limit with: ',
    meaning: 'limit',
    what: 'more runes than allowed of',
  },
  {
    pattern: /^You have too many gems in your (.*) socket group$/,
    source: 'You have too many gems in your ',
    meaning: 'limit',
    what: 'more supports than a group can hold in',
  },
  {
    pattern: /^You have too many (.+) lineage support gems allocated\./,
    source: ' lineage support gems allocated. Max allowed is ',
    meaning: 'limit',
    what: 'more lineage supports than allowed of',
  },
  {
    pattern: /^You have too many gem groups allocated\./,
    source: 'You have too many gem groups allocated. Max allowed is ',
    meaning: 'limit',
    what: 'more gem groups than the character can have',
  },
  {
    pattern: /^You have allocated \d+ too many (weapon set \d+) passives$/,
    source: 'You have allocated %d too many weapon set %d passives',
    meaning: 'limit',
    what: 'more passive points spent than allowed on',
    exceptAddedPassive: true,
  },
  {
    // Points that are free: nothing breaks.
    pattern: /^You have \d+ (Weapon set \d+) passives available$/,
    source: 'You have %d Weapon set %d passives available',
    meaning: 'said elsewhere',
    what: '',
  },
] as const satisfies readonly WarningRule[];

export const poe2Breaks = (): BreakTable => ({
  warnings: [...SHARED_WARNINGS, ...WARNINGS_POE2],
  unreserved: [
    { output: 'LifeUnreserved', label: 'Unreserved life', least: 1 },
    { output: 'ManaUnreserved', label: 'Unreserved mana', least: 0 },
    { output: 'SpiritUnreserved', label: 'Unreserved spirit', least: 0 },
  ],
  resistances: ['Fire', 'Cold', 'Lightning', 'Chaos'],
  immunities: sharedImmunities(),
});
