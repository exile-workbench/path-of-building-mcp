// What can produce a config option's state in PoE2, as data (S40 R20, D-S40-5).
// Names and lines come from PoB's own files at the pinned commit. The table grows by rows: an option without a row is answered 'not-checked'.
import type { LinePattern, SourceRule, SourceTable } from './source-rule.ts';

export const ONLY_PLAY: SourceRule = { play: [false, true], temporary: true } as const;

/** Names all three kinds of charges at once. */
export const EVERY_CHARGE: LinePattern = {
  pattern:
    /^(?:\d+% chance to )?(?:steal|gain an?|gain \d+) \w+(?: charge)?, \w+(?: charge)?,? (?:and|or) \w+ charge/i,
  example: 'Gain a Frenzy, Endurance, or Power Charge once per second while you are Stationary',
} as const;

export const GAINS_POWER: LinePattern = {
  pattern: /^(?:\d+% chance to |you )?(?:gains?|grants) (?:an?|\d+) power charge/i,
  example: '10% chance to gain a Power Charge on kill',
} as const;

export const GAINS_FRENZY: LinePattern = {
  pattern: /^(?:\d+% chance to |you )?(?:gains?|grants) (?:an?|\d+) frenzy charge/i,
  example: 'Gain a Frenzy Charge on Critical Hit',
} as const;

export const GAINS_ENDURANCE: LinePattern = {
  pattern: /^(?:\d+% chance to |you )?(?:gains?|grants) (?:an?|\d+) endurance charge/i,
  example: 'Gain an Endurance Charge when you lose a Power Charge',
} as const;

/** The wide patterns of the charges: whatever else says that somebody gains or grants them. */
export const GRANTS_POWER: LinePattern = {
  pattern: /^(?!.*\b(?:if you would|when you) gain\b).*\b(?:gain|grants?)\b.*\bpower\b.*\bcharge/i,
  example: 'Gain Power Charges instead of Frenzy Charges',
} as const;

export const GRANTS_FRENZY: LinePattern = {
  pattern: /^(?!.*\b(?:if you would|when you) gain\b).*\b(?:gain|grants?)\b.*\bfrenzy\b.*\bcharge/i,
  example: '5% chance to grant a Frenzy Charge to Allies in your Presence on Hit',
} as const;

export const GRANTS_ENDURANCE: LinePattern = {
  pattern:
    /^(?!.*\b(?:if you would|when you) gain\b).*\b(?:gain|grants?)\b.*\bendurance\b.*\bcharge/i,
  example:
    'With at least 40 Strength in Radius, Ground Slam has a 35% chance to grant an Endurance Charge when you Stun an Enemy',
} as const;

/** PoB counts absorption, affliction and brutal charges by the option of the charge they replace: those lines take nothing away. */
export const FRENZY_REPLACED: LinePattern = {
  pattern: /^gain (?:power|endurance) charges instead of frenzy charges/i,
  example: 'Gain Power Charges instead of Frenzy Charges',
} as const;

export const NO_POWER_GAIN: LinePattern = {
  pattern: /^(?:you )?(?:cannot|can't) gain power charges/i,
  example: 'Cannot gain Power Charges',
} as const;

const POWER_CHARGE = {
  gems: 'Power Siphon, Killing Palm, Siphoning Strike, Profane Ritual, Devour, Wing Blast, Lingering Illusion, Power Leylines',
  supports: "Ailith's Chimes, Guatelitzi's Ablation",
  lines: [GAINS_POWER, EVERY_CHARGE],
  maybeLines: [GRANTS_POWER],
  forbids: [
    NO_POWER_GAIN,
    {
      pattern: /^gain (?:frenzy|endurance) charges instead of power charges/i,
      example: 'Gain Endurance Charges instead of Power Charges',
    },
  ],
} as const satisfies SourceRule;

const FRENZY_CHARGE = {
  gems: "Sniper's Mark, Mist Raven, Disengage, Combat Frenzy, Cull The Weak, Engage, Rending Dash, Blood Rage",
  supports: 'Frenzied Riposte, Frenzied Slicing',
  lines: [
    GAINS_FRENZY,
    EVERY_CHARGE,
    {
      pattern: /^deflecting grants a frenzy charge/i,
      example: "Deflecting grants a Frenzy Charge if you haven't Deflected Recently",
    },
  ],
  maybeLines: [GRANTS_FRENZY],
  forbids: [FRENZY_REPLACED],
} as const satisfies SourceRule;

const ENDURANCE_CHARGE = {
  gems: 'Boneshatter, Magma Barrier',
  supports:
    'Armour Break, Armour Break II, Armour Break III, Perfected Endurance, Enduring Impact I, Enduring Impact II',
  lines: [GAINS_ENDURANCE, EVERY_CHARGE],
  maybeLines: [GRANTS_ENDURANCE],
  forbids: [
    {
      pattern: /^gain (?:power|frenzy) charges instead of endurance charges/i,
      example: 'Gain Frenzy Charges instead of Endurance Charges',
    },
  ],
} as const satisfies SourceRule;

export const NO_ELEMENTAL_AILMENT: LinePattern = {
  pattern: /^cannot inflict elemental ailments/i,
  example: 'Cannot inflict Elemental Ailments',
} as const;

export const ADDED_LIGHTNING: LinePattern = {
  pattern: /^(?:adds \d+ to \d+|gain \d+% of .*damage as extra) lightning damage/i,
  example: 'Adds 1 to 100 Lightning Damage',
} as const;

// A hit's lightning damage shocks by its size (CalcOffence.lua, ShockChanceOnHit), so a skill of lightning hits is a source.
const SHOCK = {
  gems: 'Arc, Ball Lightning, Falling Thunder, Galvanic Rounds, Gathering Storm, Lightning Arrow, Lightning Bolt, Lightning Rod, Lightning Spear, Lightning Warp, Orb of Storms, Plasma Blast, Spark, Storm Lance, Storm Wave, Stormcaller Arrow, Tempest Flurry, Thunderous Leap, Thunderstorm',
  maybeGems:
    "Apocalypse, Blade Conduit, Charged Slash, Charged Staff, Chargedflame, Conductive Runes, Conduit, Conduit of the Stormy Seas, Crackling Palm, Electrocuting Arrow, Electrocution Trap, Elemental Expression, Elemental Storm, Elemental Sundering, Elemental Surge, Enervating Nova, Explosive Transmutation, Fulminating Concoction, Galvanic Field, Herald of Thunder, His Scattering Calamity, Kalguuran Standard, Lightning Conduit, Magnetic Salvo, Mana Battery, Mana Tempest, Pinnacle of Power, Primal Strikes, Righteous Descent, Shattering Spite, Shock and Awe, Shockburst Shards, Shockchain Arrow, Siphoning Strike, Snap, Sorcery Ward, Storm Caster, Stormblast Bolts, Stormhunt, Sulphite Grenade, Thunderous Impact, Tornado, Trinity, Valako's Charge, Vivid Stampede, Voltaic Barrier, Voltaic Grenade",
  stoppedBy: "Eonyr's Thunder, Stormchain, Elemental Focus, Elemental Confluence, Pure Brutality",
  lines: [
    { pattern: /^\d+% chance to shock\b(?! attackers)/i, example: '10% chance to Shock' },
    {
      pattern: /^targets you electrocute are shocked/i,
      example: 'Targets you Electrocute are Shocked',
    },
  ],
  maybeLines: [
    ADDED_LIGHTNING,
    {
      pattern: /\bcontributes to shock chance/i,
      example: 'All Damage from Hits Contributes to Shock Chance',
    },
  ],
  forbids: [NO_ELEMENTAL_AILMENT],
} as const satisfies SourceRule;

export const ADDED_FIRE: LinePattern = {
  pattern: /^(?:adds \d+ to \d+|gain \d+% of .*damage as extra) fire damage/i,
  example: 'Gain 10% of Damage as Extra Fire Damage',
} as const;

const IGNITE = {
  gems: 'Detonate Dead, Detonating Arrow, Ember Fusillade, Explosive Grenade, Explosive Shot, Fire Trap, Fireball, Firebolt, Firestorm, Flame Breath, Flame Wall, Flameblast, Incendiary Shot, Incinerate, Living Bomb, Molten Blast, Phantasmal Arrow, Rolling Magma, Solar Orb, Volatile Dead, Volcanic Fissure, Volcano',
  maybeGems:
    "Ancestral Cry, Apocalypse, Black Powder Blitz, Blazing Glare, Bunkerbuster, Burning Effigy, Candlemaker's Incinerate, Chargedflame, Cluster Grenade, Decompose, Detonate Minion, Elemental Expression, Elemental Storm, Elemental Sundering, Elemental Surge, Explosive Concoction, Explosive Spear, Explosive Transmutation, Forge Hammer, Forge of the Molten One, Frostflame, Frostflame Nova, Fury of the Mountain, Gas Arrow, Gas Grenade, Gemini Surge, Herald of Ash, His Winnowing Flame, Holyflame Link, Infernal Cry, Infernal Step, Magma Barrier, Molten Crash, Molten Forge, Molten Shower, Oil Grenade, Perfect Strike, Pinnacle of Power, Poison Trap, Radiance, Rapid Shot, Release Toxins, Shattering Spite, Siege Ballista, Smash to Smithereens, Snap, Sorcery Ward, Spear of Solaris, Spirit of Ngamahu, Spirits of Solerai, Summon Infernal Hound, Tear Through Reality, Temper Weapon, Tornado, Walking Calamity",
  stoppedBy:
    "Immolate, Innocence's Ambition, Flame Pillar, Solerai's Spite, Elemental Focus, Elemental Confluence, Pure Brutality",
  lines: [
    {
      pattern: /^hits with this weapon always ignite/i,
      example: 'Hits with this Weapon always Ignite targets that are on Full Life',
    },
  ],
  maybeLines: [
    ADDED_FIRE,
    {
      pattern: /\bcontributes to flammability and ignite magnitudes/i,
      example: 'Cold Damage from Hits also Contributes to Flammability and Ignite Magnitudes',
    },
  ],
  forbids: [NO_ELEMENTAL_AILMENT],
} as const satisfies SourceRule;

const COLD_HITS =
  'Comet, Escape Shot, Fangs of Frost, Freezing Salvo, Freezing Shards, Frost Bomb, Frost Wall, Frostbolt, Glacial Bolt, Glacial Lance, Hailstorm Rounds, Ice Nova, Ice Shot, Ice Strike, Permafrost Bolts, Wave of Frost';
const COLD_PERHAPS =
  "Apocalypse, Arctic Armour, Arctic Howl, Arctic Tomb, Arohongui's Bloodmoon, Bitter Dead, Blessing of Lunaris, Elemental Expression, Elemental Storm, Elemental Sundering, Elemental Surge, Explosive Transmutation, Eye of Winter, Fangs of Agnar, Fragments Of The Past, Freezing Trap, Frost Darts, Frostflame, Frostflame Nova, Frozen Locus, Gelid Palm, Gemini Surge, Geyser, Glacial Cascade, Grim Pillars, Herald of Ice, Ice Fragments, Ice Shards, Ice-Tipped Arrows, Icestorm, Lunar Assault, Lunar Blessing, Moonbeams, Pinnacle of Power, Requiem, Shard of Winter, Shattering Concoction, Shattering Palm, Shred, Snap, Snipe, Soaring Midnight, Sorcery Ward, Spark, Starborn Onslaught, Storm Caster, Tasalio's Charge, Tempest of the Snowy Peaks, The Stars Answer, Tornado";

export const ADDED_COLD: LinePattern = {
  pattern: /^(?:adds \d+ to \d+|gain \d+% of .*damage as extra) cold damage/i,
  example: 'Adds 12 to 22 Cold Damage',
} as const;

const CHILL = {
  gems: `${COLD_HITS}, Heart of Ice`,
  maybeGems: COLD_PERHAPS,
  stoppedBy: 'Elemental Focus, Elemental Confluence, Pure Brutality',
  maybeLines: [
    ADDED_COLD,
    {
      pattern: /\bcontributes to chill magnitude/i,
      example: 'All Damage from Hits Contributes to Chill Magnitude',
    },
  ],
  forbids: [NO_ELEMENTAL_AILMENT],
} as const satisfies SourceRule;

const FREEZE = {
  gems: COLD_HITS,
  maybeGems: COLD_PERHAPS,
  stoppedBy:
    "Frostfire, Biting Frost I, Biting Frost II, Elemental Discharge, Sin's Lament, Morrigan's Insight, Sevira's Malice, Elemental Focus, Elemental Confluence, Pure Brutality",
  lines: [{ pattern: /^\d+% chance to freeze\b/i, example: '10% chance to Freeze' }],
  maybeLines: [
    ADDED_COLD,
    {
      pattern: /\bcontributes to freeze buildup/i,
      example: 'All Damage from Hits Contributes to Freeze Buildup',
    },
  ],
  forbids: [NO_ELEMENTAL_AILMENT],
} as const satisfies SourceRule;

const POISON = {
  gems: 'Viper Strike, Poisonburst Arrow, Bursting Fen Toad, Gas Arrow, Gas Grenade',
  maybeGems:
    'Acidic Concoction, Dart Traps, Herald of Plague, Plague Bearer, Poison Trap, Raise Husk, Ravenous Swarm, Release Toxins',
  supports: 'Poison I, Poison II, Poison III, Bursting Plague, Poison Spores',
  lines: [
    {
      pattern: /^(?:\d+% chance to |always )?poison (?:cursed enemies )?on hit\b/i,
      example: '20% chance to Poison on Hit with Attacks',
    },
  ],
  maybeLines: [
    {
      pattern: /^(?!.*\bcannot\b).*\b(?:chance to|causes?|inflicts?) poison\b/i,
      example: '50% chance to Cause Poison on Critical Hit',
    },
  ],
} as const satisfies SourceRule;

const BLEED = {
  gems: 'Rapid Assault, Rake, Perforate',
  maybeGems:
    "Arohongui's Bloodmoon, Azmerian Wolf, Blood Sacrifice, Bloodied Blade, Bone Blast, Gladiator's Prowess",
  supports: 'Bleed I, Bleed II, Bleed III, Malady',
  stoppedBy: 'Bloodlust, Bleed IV, Haemocrystals, Blood Reave',
  lines: [
    {
      pattern: /^(?:attacks have )?\d+% chance to inflict bleeding/i,
      example: 'Attacks have 15% chance to inflict Bleeding',
    },
    {
      pattern: /^(?:hits that stun inflict|inflicts) bleeding\b/i,
      example: 'Hits that Stun inflict Bleeding',
    },
  ],
  maybeLines: [
    {
      pattern: /^(?!.*\bcannot\b).*\binflicts? bleeding\b/i,
      example: 'Ambushing Hits with this weapon inflict Bleeding',
    },
  ],
} as const satisfies SourceRule;

const MARKS = "Assassin's Mark, Bloodhound's Mark, Freezing Mark, Sniper's Mark, Voltaic Mark";

export const CURSES_ENEMIES: LinePattern = {
  pattern: /^curse enemies with /i,
  example: 'Curse Enemies with Temporal Chains on Hit',
} as const;

// PoB counts a mark as a curse, and marks the enemy cursed by itself (CalcPerform.lua, conditions["Cursed"]).
const CURSE = {
  gems: `Despair, Dominate, Elemental Weakness, Enfeeble, Repulsion, Temporal Chains, Vulnerability, ${MARKS}`,
  supports: "Doedre's Undoing",
  lines: [CURSES_ENEMIES],
  pobCounts: 'all',
} as const satisfies SourceRule;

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
} as const satisfies SourceRule;

const WARCRY = {
  gems: 'Ancestral Cry, Arctic Howl, Ferocious Roar, Fervent Cry, Fortifying Cry, Infernal Cry, Intimidate, Seismic Cry',
  maybeGems: 'Lunar Blessing, Whispers of the Damned',
} as const satisfies SourceRule;

export const GRANTS_ONSLAUGHT: LinePattern = {
  pattern: /\b(?:gain|grants?|supported by level \d+) onslaught\b/i,
  example:
    'Your Totems grant Onslaught to allies in their Presence if they have been Summoned for 4 seconds',
} as const;

export const GRANTS_RAGE: LinePattern = {
  pattern: /^(?!.*\brage also grants?\b).*\b(?:gain|grants?|regenerate) (?:\w+ )?rage\b/i,
  example: 'Warcries grant 2 Rage per 5 Power of Enemies in range',
} as const;

export const SOURCES_POE2: SourceTable = {
  usePowerCharges: POWER_CHARGE,
  overridePowerCharges: { ...POWER_CHARGE, needs: 'usePowerCharges' },
  conditionGainedPowerChargeRecently: POWER_CHARGE,
  useFrenzyCharges: FRENZY_CHARGE,
  overrideFrenzyCharges: { ...FRENZY_CHARGE, needs: 'useFrenzyCharges' },
  conditionGainedFrenzyChargeRecently: FRENZY_CHARGE,
  useEnduranceCharges: ENDURANCE_CHARGE,
  overrideEnduranceCharges: { ...ENDURANCE_CHARGE, needs: 'useEnduranceCharges' },

  conditionEnemyShocked: SHOCK,
  conditionShockEffect: { ...SHOCK, needs: 'conditionEnemyShocked' },
  conditionShockedEnemyRecently: SHOCK,
  conditionEnemyIgnited: IGNITE,
  conditionEnemyBurning: IGNITE,
  conditionIgnitedEnemyRecently: IGNITE,
  conditionEnemyChilled: CHILL,
  conditionEnemyChilledEffect: { ...CHILL, needs: 'conditionEnemyChilled' },
  conditionChilledEnemyRecently: CHILL,
  conditionEnemyFrozen: FREEZE,
  conditionFrozenEnemyRecently: FREEZE,
  conditionEnemyPoisoned: POISON,
  conditionEnemyBleeding: BLEED,
  conditionEnemyCursed: CURSE,
  conditionEnemyIntimidated: {
    gems: 'Intimidate',
    maybeGems: 'Skeletal Brute',
    lines: [
      {
        pattern: /^\d+% chance to intimidate enemies\b/i,
        example: '25% chance to Intimidate Enemies for 4 seconds on Hit',
      },
    ],
    maybeLines: [
      {
        pattern: /^(?!.*\b(?:effect of|level of)\b).*\bintimidat/i,
        example: 'Intimidate Enemies on Block for 4 seconds',
      },
    ],
  },
  conditionCursedEnemyRecently: { ...CURSE, pobCounts: 'lines' },
  conditionCastMarkRecently: { gems: MARKS },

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

  // PoB gives the buff by itself for Savage Fury and for the lines it understands.
  buffOnslaught: {
    gems: 'Savage Fury',
    lines: [
      {
        pattern: /^(?:\d+% chance to )?gain onslaught\b/i,
        example: '10% chance to gain Onslaught for 4 seconds on Hit',
      },
      {
        pattern: /^(?:you gain |you have |grants )?onslaught\b/i,
        example: 'You gain Onslaught for 3 seconds on Kill',
      },
    ],
    maybeLines: [GRANTS_ONSLAUGHT],
    pobCounts: 'all',
  },
  multiplierRage: {
    gems: 'Maul, Ferocious Roar, Eternal Rage, Fury of the Mountain, Walking Calamity',
    maybeGems: 'Sanguine Revelry',
    supports:
      "Rage I, Rage II, Rage III, Raging Cry, Bloodthirst, Medved's Felling, Inner Rage, Helbrym's Hide, Relentless Rage",
    lines: [
      { pattern: /^(?:gain|grants|regenerate) \d+ rage\b/i, example: 'Gain 5 Rage on Melee Hit' },
      {
        pattern: /^\d+ rage regenerated for every/i,
        example: '1 Rage Regenerated for every 25 Mana Regeneration per Second',
      },
    ],
    ...{ maybeLines: [GRANTS_RAGE], play: [0, 10, 20, 30], temporary: true },
  },
  multiplierWitheredStackCount: {
    gems: 'Wither, Withering Presence',
    maybeGems: 'Covenant of Ghorr, His Foul Emergence',
    supports: 'Withering Touch',
    lines: [
      {
        pattern: /^unwithered enemies are withered/i,
        example: 'Unwithered enemies are Withered for 8 seconds when they enter your Presence',
      },
    ],
    maybeLines: [
      {
        pattern: /^\d+% chance to wither on hit/i,
        example: '10% chance to Wither on Hit for 4 seconds per Necrotic Poison on targets',
      },
    ],
    play: [0, 5, 10],
  },
  multiplierTailwind: {
    lines: [
      {
        pattern: /^gain (?:\d+ )?tailwind\b/i,
        example: 'Gain Tailwind on Critical Hit, no more than once per second',
      },
    ],
    ...{ play: [0, 5, 10], temporary: true },
  },
  configResonanceCount: { gems: 'Trinity', play: [0, 100, 200, 300], temporary: true },

  conditionUsedWarcryRecently: WARCRY,
  conditionUsedWarcryInPast8Seconds: WARCRY,
  multiplierWarcryUsedRecently: {
    ...WARCRY,
    play: [1, 2, 3],
    needs: 'conditionUsedWarcryRecently',
  },

  conditionKilledRecently: ONLY_PLAY,
  conditionHitRecently: ONLY_PLAY,
  conditionCritRecently: ONLY_PLAY,
  conditionNonCritRecently: ONLY_PLAY,
  conditionBeenHitRecently: ONLY_PLAY,
  conditionStunnedRecently: ONLY_PLAY,
  conditionUsedSkillRecently: ONLY_PLAY,
  conditionDodgeRolledRecently: ONLY_PLAY,
  conditionMoving: ONLY_PLAY,
  conditionFullLife: ONLY_PLAY,
  conditionEnemyFullLife: ONLY_PLAY,
  conditionEnemyLowLife: ONLY_PLAY,
  enemyIsBoss: { play: 'choices' },
} as const;
