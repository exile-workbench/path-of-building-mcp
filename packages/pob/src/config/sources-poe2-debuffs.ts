// What can put Exposure and Parried on an enemy in PoE2, a part of the table in sources-poe2.ts.
import type { LinePattern, SourceRule, SourceTable } from './source-rule.ts';

const ELEMENTAL_EXPOSURE = {
  pattern: /^(?:inflicts? elemental|enemies in your presence have) exposure\b/i,
  example: 'Inflict Elemental Exposure on Hit, lowering Total Elemental Resistances by 25%',
} as const satisfies LinePattern;

export const EXPOSES: LinePattern = {
  pattern: /^(?!.*\bexposure you inflict\b).*\b(?:inflicts?|apply|have)\b.*\bexposure\b/i,
  example:
    'Skills which require Glory generate 5 Glory every 2 seconds Enemies in your Presence have Exposure',
} as const;

// Frost Bomb "inflicts Elemental Exposure" in PoB's words. The others say "Exposure" and name no element, so they stay open.
const EXPOSURE = {
  gems: 'Frost Bomb',
  maybeGems: "Candlemaker's Incinerate, Molten Blast, Primal Strikes, Shattering Concoction",
  supports: 'Fire Exposure, Cold Exposure, Lightning Exposure, Exposing Cry, Subjugation',
  maybeLines: [EXPOSES],
  provenByRead: true,
} as const satisfies SourceRule;

const PARRIED = {
  gems: 'Parry, Refutation, Redirection',
  maybeLines: [
    {
      pattern: /\b(?:applies|inflicts) parried on hit\b/i,
      example: 'Engage applies Parried on Hit while in Off-hand',
    },
  ],
  ...{ provenByRead: true, temporary: true },
} as const satisfies SourceRule;

export const ENEMY_DEBUFFS_POE2: SourceTable = {
  conditionEnemyFireExposure: {
    ...EXPOSURE,
    lines: [
      ELEMENTAL_EXPOSURE,
      {
        pattern: /^inflict fire exposure\b/i,
        example: 'Inflict Fire Exposure on Shocking an Enemy',
      },
    ],
  },
  conditionEnemyColdExposure: {
    ...EXPOSURE,
    lines: [
      ELEMENTAL_EXPOSURE,
      {
        pattern: /^inflict cold exposure\b/i,
        example: 'Inflict Cold Exposure on Igniting an Enemy',
      },
    ],
  },
  conditionEnemyLightningExposure: {
    ...EXPOSURE,
    lines: [
      ELEMENTAL_EXPOSURE,
      {
        pattern: /^inflict lightning exposure\b/i,
        example: 'Inflict Lightning Exposure on Critical Hit',
      },
    ],
  },
  parryActive: PARRIED,
} as const;
