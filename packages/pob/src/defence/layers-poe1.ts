// What the defence report of a PoE1 build shows beside the parts both games have, and the shape of such a table (S43 R45, R46).
import { poe1Headline } from '../answers/headline-poe1.ts';
import { numberOf, numberText } from '../answers/value.ts';
import type { HeadlineCell, HitKind } from '../answers/value.ts';
import type { Outputs } from '../engine/protocol.ts';

/** One output of a layer. Its label is the headline's where the headline has it. */
export type LayerCell = HeadlineCell & {
  /** The chance before luck and the enemy, and its cap. */
  readonly capped?: { readonly name: string; readonly cap: string };
  readonly notes?: (outputs: Outputs) => readonly string[];
};

/** One thing that avoids or softens a hit. With every cell at 0 the build has none of it. */
export type Layer = { readonly name: string; readonly cells: readonly LayerCell[] };

export type DefenceTable = {
  /** Those only this game has, or has in its own way. */
  readonly layers: readonly Layer[];
  /** PoB's ailments of this game: the start of the output's name, and the word for a reader. */
  readonly ailments: readonly { readonly name: string; readonly word: string }[];
  readonly also: readonly LayerCell[];
  /** R46: what no max hit counts. */
  readonly notInMaxHit: string;
};

export const NOT_IN_MAX_HIT = 'not in the max hits';

// Only at 100 %, in full for a spell and by half for the average of all hits (`vendor/pob1/src/Modules/CalcDefence.lua:2097-2109`).
const suppressionNotes = (outputs: Outputs): readonly string[] => [
  `takes ${numberText(numberOf(outputs, 'SpellSuppressionEffect') ?? 0)}% off a suppressed spell hit`,
  numberOf(outputs, 'EffectiveSpellSuppressionChance') === 100
    ? "in the max hits while the config's enemy deals spell hits, by half for the average of all hits, not for attacks"
    : `${NOT_IN_MAX_HIT}, PoB counts it there only at 100%`,
];

// PoB halves the chance of a stun only while the shield is larger than the hit (`vendor/pob1/src/Modules/CalcDefence.lua:2210-2214`).
const stunNotes = (outputs: Outputs): readonly string[] => {
  const hit = numberOf(outputs, 'totalTakenHit') ?? Infinity;
  return (numberOf(outputs, 'EnergyShield') ?? 0) > hit
    ? [
        `counts the help of energy shield, only while the shield is larger than the hit, here ${numberText(hit)} after mitigation`,
      ]
    : [];
};

/** Evasion of both games. `evaded` are the hits the game lets a character evade. */
export const evasionOf = (evaded: readonly HitKind[], notes: readonly string[]): Layer => ({
  name: 'evasion',
  cells: [
    { name: 'Evasion', label: 'Evasion rating', unit: '' },
    {
      name: 'EvadeChance',
      label: 'Chance to evade',
      unit: '%',
      kinds: evaded,
      notes: () => [...notes, NOT_IN_MAX_HIT],
    },
  ],
});

/** PoB's ailments of both games (`vendor/pob2/src/Modules/Data.lua:420`). */
export const AILMENTS = [
  { name: 'Bleed', word: 'bleeding' },
  { name: 'Poison', word: 'poison' },
  { name: 'Ignite', word: 'ignite' },
  { name: 'Chill', word: 'chill' },
  { name: 'Freeze', word: 'freeze' },
  { name: 'Shock', word: 'shock' },
] as const;

const LAYERS = [
  {
    name: 'spell suppression',
    cells: [
      {
        name: 'EffectiveSpellSuppressionChance',
        label: 'Spell suppression chance',
        unit: '%',
        notes: suppressionNotes,
      },
    ],
  },
  {
    name: 'attack dodge',
    cells: [
      {
        name: 'AttackDodgeChance',
        label: 'Attack dodge chance',
        unit: '%',
        notes: () => [NOT_IN_MAX_HIT],
      },
    ],
  },
  {
    name: 'spell dodge',
    cells: [
      {
        name: 'SpellDodgeChance',
        label: 'Spell dodge chance',
        unit: '%',
        notes: () => [NOT_IN_MAX_HIT],
      },
    ],
  },
] as const satisfies readonly Layer[];

export const poe1Defence = (): DefenceTable => ({
  // PoB leaves evasion out of the chance not to be hit by a spell (`vendor/pob1/src/Modules/CalcDefence.lua:1717-1720`).
  layers: [evasionOf(poe1Headline().evaded, ['attacks only, not spells']), ...LAYERS],
  // `vendor/pob1/src/Modules/Data.lua:419`.
  ailments: [
    ...AILMENTS,
    { name: 'Scorch', word: 'scorch' },
    { name: 'Brittle', word: 'brittle' },
    { name: 'Sap', word: 'sap' },
  ],
  also: [{ name: 'StunAvoidChance', label: 'Chance to avoid a stun', unit: '%', notes: stunNotes }],
  notInMaxHit:
    'evasion, block, dodge, a suppression chance below 100%, a second hit, damage over time',
});
