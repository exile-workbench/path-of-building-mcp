// What can produce a config option's state in PoE1, as data. The wordings both games share stand in sources-poe2.ts.
import type { LinePattern, SourceRule, SourceTable } from './source-rule.ts';
import {
  ADDED_COLD,
  ADDED_FIRE,
  ADDED_LIGHTNING,
  CURSES_ENEMIES,
  FRENZY_REPLACED,
  GAINS_ENDURANCE,
  GAINS_FRENZY,
  GAINS_POWER,
  GRANTS_ENDURANCE,
  GRANTS_FRENZY,
  GRANTS_ONSLAUGHT,
  GRANTS_POWER,
  GRANTS_RAGE,
  NO_ELEMENTAL_AILMENT,
  NO_POWER_GAIN,
  ONLY_PLAY,
  EVERY_CHARGE,
} from './sources-poe2.ts';
import { EXPOSES } from './sources-poe2-debuffs.ts';

const POWER_CHARGE = {
  gems: "Assassin's Mark, Power Siphon, Power Siphon of the Archmage, Vaal Power Siphon, Flicker Strike of Power",
  supports: 'Power Charge On Critical, Charged Traps',
  lines: [GAINS_POWER, EVERY_CHARGE],
  maybeLines: [GRANTS_POWER],
  forbids: [NO_POWER_GAIN],
} as const satisfies SourceRule;

const FRENZY_CHARGE = {
  gems: "Frenzy, Frenzy of Onslaught, Blood Rage, Cold Snap, Vaal Cold Snap, Poacher's Mark",
  supports: 'Charged Mines',
  lines: [GAINS_FRENZY, EVERY_CHARGE],
  maybeLines: [GRANTS_FRENZY],
  forbids: [FRENZY_REPLACED],
} as const satisfies SourceRule;

const ENDURANCE_CHARGE = {
  gems: "Enduring Cry, Warlord's Mark",
  supports: 'Endurance Charge on Melee Stun',
  lines: [GAINS_ENDURANCE, EVERY_CHARGE],
  maybeLines: [GRANTS_ENDURANCE],
  forbids: [
    {
      pattern: /^(?:you )?(?:cannot|can't) gain endurance charges/i,
      example: 'Cannot gain Endurance Charges',
    },
  ],
} as const satisfies SourceRule;

const NO_AILMENT = {
  pattern: /^cannot ignite, chill, freeze or shock/i,
  example: 'Cannot Ignite, Chill, Freeze or Shock',
} as const satisfies LinePattern;

const ALWAYS_ALL = {
  pattern: /^always freeze, shock and ignite/i,
  example: 'Always Freeze, Shock and Ignite',
} as const satisfies LinePattern;

const WEAPON_ALWAYS_ALL = {
  pattern: /^hits with this weapon always ignite, freeze, and shock/i,
  example: 'Hits with this Weapon always Ignite, Freeze, and Shock',
} as const satisfies LinePattern;

const CHANCE_OF_ALL = {
  pattern: /^\d+% chance to freeze, shock and ignite/i,
  example: '10% chance to Freeze, Shock and Ignite',
} as const satisfies LinePattern;

const NO_AILMENT_SUPPORTS =
  'Elemental Focus, Awakened Elemental Focus, Brutality, Awakened Brutality';

// A PoE1 hit shocks, ignites or freezes on a critical strike or by a chance, which the facts do not hold: those skills only may give it.
const SHOCK = {
  gems: 'Summon Skitterbots',
  maybeGems:
    'Arc, Arc of Oscillating, Arc of Surging, Arcane Cloak, Arcane Link, Ball Lightning, Ball Lightning of Orbiting, Ball Lightning of Static, Charged Dash, Charged Dash of Projection, Crackling Lance, Crackling Lance of Branching, Crackling Lance of Disintegration, Discharge, Discharge of Misery, Divine Ire, Divine Ire of Disintegration, Divine Ire of Holy Lightning, Divine Retribution, Elemental Hit, Elemental Hit of the Spectrum, Energy Blade, Explosive Concoction, Explosive Concoction of Destruction, Galvanic Arrow, Galvanic Arrow of Energy, Galvanic Arrow of Surging, Galvanic Field, Galvanic Field of Intensity, Herald of Thunder, Holy Hammers, Holy Hammers of Spirals, Holy Sweep, Holy Sweep of Hammerfalls, Hydrosphere, Lightning Arrow, Lightning Arrow of Electrocution, Lightning Conduit, Lightning Conduit of the Heavens, Lightning Spire Trap, Lightning Spire Trap of Overloading, Lightning Spire Trap of Zapping, Lightning Strike, Lightning Strike of Arcing, Lightning Tendrils, Lightning Tendrils of Eccentricity, Lightning Tendrils of Escalation, Lightning Trap, Lightning Trap of Sparking, Lightning Warp, Mana-Infused Staff, Manabond, Orb of Storms, Orb of Storms of Squalls, Pact of Lycia, Penance Brand, Penance Brand of Conduction, Penance Brand of Dissipation, Power Siphon of the Archmage, Shield of Light, Shock Nova, Shock Nova of Procession, Sigil of Power, Smite, Smite of Divine Judgement, Spark, Spark of Unpredictability, Spark of the Nova, Static Strike, Static Strike of Gathering Lightning, Storm Brand, Storm Brand of Indecision, Storm Burst, Storm Burst of Repulsion, Storm Call, Storm Rain, Storm Rain of the Conduit, Storm Rain of the Fence, Stormbind, Stormbind of Teleportation, Stormblast Mine, Tempest Shield, Thunderstorm, Tornado of Elemental Turbulence, Vaal Arc, Vaal Lightning Arrow, Vaal Lightning Strike, Vaal Lightning Trap, Vaal Lightning Warp, Vaal Smite, Vaal Spark, Vaal Storm Call, Voltaxic Burst, Wave of Conviction, Wild Strike, Wild Strike of Extremes, Wrath',
  stoppedBy: NO_AILMENT_SUPPORTS,
  lines: [
    ALWAYS_ALL,
    WEAPON_ALWAYS_ALL,
    { pattern: /^hits always shock$/i, example: 'Hits always Shock' },
  ],
  maybeLines: [
    CHANCE_OF_ALL,
    { pattern: /^\d+% chance to shock\b(?! attackers)/i, example: '10% chance to Shock' },
    ADDED_LIGHTNING,
  ],
  forbids: [
    NO_ELEMENTAL_AILMENT,
    NO_AILMENT,
    { pattern: /^cannot inflict shock/i, example: 'Cannot inflict Shock' },
  ],
} as const satisfies SourceRule;

const IGNITE = {
  maybeGems:
    'Anger, Armageddon Brand, Armageddon Brand of Recall, Armageddon Brand of Volatility, Artillery Ballista, Artillery Ballista of Cross Strafe, Artillery Ballista of Focus Fire, Blast Rain, Blast Rain of Trarthus, Blazing Salvo, Bodyswap, Burning Arrow, Burning Arrow of Vigour, Conflagration, Consecrated Path, Consecrated Path of Endurance, Cremation, Cremation of Exhuming, Cremation of the Volcano, Detonate Dead, Detonate Dead of Chain Reaction, Detonate Dead of Scavenging, Discharge, Discharge of Misery, Divine Blast, Divine Blast of Radiance, Elemental Hit, Elemental Hit of the Spectrum, Explosive Arrow, Explosive Concoction, Explosive Concoction of Destruction, Explosive Trap, Explosive Trap of Shrapnel, Fire Trap, Fire Trap of Blasting, Fireball, Fireball of Radiation, Firestorm, Firestorm of Meteors, Firestorm of Pelting, Flame Dash, Flame Dash of Return, Flame Link, Flame Surge, Flame Surge of Combusting, Flame Wall, Flameblast, Flameblast of Celerity, Flameblast of Contraction, Flamethrower Trap, Flamethrower Trap of Stability, Herald of Ash, Holy Flame Totem, Holy Flame Totem of Ire, Incinerate, Incinerate of Expanse, Incinerate of Venting, Infernal Blow, Infernal Blow of Immolation, Infernal Cry, Molten Shell, Molten Strike, Molten Strike of the Zenith, Purifying Flame, Purifying Flame of Revelations, Pyroclast Mine, Pyroclast Mine of Sabotage, Righteous Fire, Righteous Fire of Arcane Devotion, Rolling Magma, Scorching Ray, Scorching Ray of Immolation, Searing Bond, Searing Bond of Detonation, Shield Crush of the Chieftain, Tectonic Slam, Tectonic Slam of Cataclysm, Tornado of Elemental Turbulence, Vaal Burning Arrow, Vaal Detonate Dead, Vaal Fireball, Vaal Firestorm, Vaal Flameblast, Vaal Molten Shell, Vaal Molten Strike, Vaal Righteous Fire, Vaal Volcanic Fissure, Volatile Dead, Volatile Dead of Confinement, Volatile Dead of Seething, Volcanic Fissure, Volcanic Fissure of Snaking, Wave of Conviction, Wave of Conviction of Trarthus, Wild Strike, Wild Strike of Extremes',
  stoppedBy: NO_AILMENT_SUPPORTS,
  lines: [
    ALWAYS_ALL,
    WEAPON_ALWAYS_ALL,
    { pattern: /^hits always ignite$/i, example: 'Hits always Ignite' },
  ],
  maybeLines: [
    CHANCE_OF_ALL,
    { pattern: /^\d+% chance to ignite\b/i, example: '10% chance to Ignite' },
    ADDED_FIRE,
  ],
  forbids: [
    NO_ELEMENTAL_AILMENT,
    NO_AILMENT,
    { pattern: /^cannot inflict ignite/i, example: 'Cannot inflict Ignite' },
  ],
} as const satisfies SourceRule;

const COLD_HITS =
  'Cold Snap, Cold Snap of Power, Freezing Pulse, Frost Blades, Frost Bomb, Frostbolt, Glacial Cascade, Glacial Hammer, Ice Crash, Ice Nova, Ice Nova of Frostbolts, Ice Shot, Ice Spear, Ice Spear of Splitting, Ice Trap, Vaal Cold Snap, Vaal Ice Nova, Winter Orb';
// Auras of added cold damage and the skills whose words leave the cold hit open.
const COLD_PERHAPS =
  'Creeping Frost of Floes, Discharge, Discharge of Misery, Elemental Hit, Elemental Hit of the Spectrum, Explosive Concoction, Explosive Concoction of Destruction, Eye of Winter, Eye of Winter of Finality, Eye of Winter of Transience, Frost Blades of Katabasis, Frost Bomb of Forthcoming, Frost Bomb of Instability, Frost Shield, Frost Wall, Frostblink of Wintry Blast, Frozen Legion, Frozen Legion of Rallying, Glacial Cascade of the Fissure, Glacial Hammer of Shattering, Glacial Shield Swipe, Hatred, Herald of Ice, Hydrosphere, Ice Crash of Cadence, Ice Nova of Deep Freeze, Ice Shot of Penetration, Ice Trap of Hollowness, Icicle Mine, Icicle Mine of Fanning, Icicle Mine of Sabotage, Siphoning Trap, Siphoning Trap of Pain, Spectral Shield Throw of Shattering, Summon Ice Golem, Tornado of Elemental Turbulence, Vaal Arctic Armour, Vaal Glacial Hammer, Vaal Ice Shot, Vortex of Projection, Wild Strike, Wild Strike of Extremes';

const NO_COLD_AILMENT = {
  pattern: /^cannot inflict freeze or chill/i,
  example: 'Cannot inflict Freeze or Chill',
} as const satisfies LinePattern;

// PoB chills the enemy by itself for a chilling area or a chill without a hit (CalcPerform.lua, the skill types ChillingArea and NonHitChill).
const CHILLING_AREAS =
  'Arctic Armour, Cold Snap, Creeping Frost, Frostblink, Summon Skitterbots, Vaal Cold Snap, Vortex, Wintertide Brand';

// Every cold hit chills. The last six chill by their own words.
const CHILL = {
  gems: `${COLD_HITS}, Arctic Armour, Creeping Frost, Frostblink, Summon Skitterbots, Vortex, Wintertide Brand`,
  maybeGems: COLD_PERHAPS,
  stoppedBy: NO_AILMENT_SUPPORTS,
  maybeLines: [ADDED_COLD],
  forbids: [NO_ELEMENTAL_AILMENT, NO_AILMENT, NO_COLD_AILMENT],
} as const satisfies SourceRule;

const FREEZE = {
  maybeGems: `${COLD_HITS}, ${COLD_PERHAPS}`,
  stoppedBy: NO_AILMENT_SUPPORTS,
  lines: [ALWAYS_ALL, WEAPON_ALWAYS_ALL],
  maybeLines: [
    { pattern: /^\d+% chance to freeze\b/i, example: '10% chance to Freeze' },
    ADDED_COLD,
  ],
  forbids: [NO_ELEMENTAL_AILMENT, NO_AILMENT, NO_COLD_AILMENT],
} as const satisfies SourceRule;

const POISON = {
  gems: 'Viper Strike, Viper Strike of the Mamba, Herald of Agony',
  maybeGems: 'Pestilent Strike, Poisonous Concoction, Poisonous Concoction of Bouncing',
  supports: 'Chance to Poison',
  lines: [{ pattern: /^\d+% chance to poison on hit\b/i, example: '20% chance to Poison on Hit' }],
  maybeLines: [
    {
      pattern: /^(?:\w+ skills|melee attacks) have \d+% chance to poison on hit/i,
      example: 'Melee Attacks have 30% chance to Poison on Hit',
    },
    {
      pattern: /^\d+% chance to poison with melee weapons/i,
      example: '20% chance to Poison with Melee Weapons',
    },
  ],
} as const satisfies SourceRule;

const BLEED = {
  maybeGems: 'Bladestorm, Lacerate, Puncture, Vulnerability',
  supports: 'Chance to Bleed',
  stoppedBy: 'Bloodlust',
  lines: [
    { pattern: /^causes bleeding on hit/i, example: 'Causes Bleeding on Hit' },
    {
      pattern: /^(?:melee )?attacks (?:have \d+% chance to )?cause bleeding/i,
      example: 'Attacks have 25% chance to cause Bleeding',
    },
  ],
  maybeLines: [
    {
      pattern: /^\d+% chance to cause bleeding (?:on|with)/i,
      example: '50% chance to Cause Bleeding on Critical Strike',
    },
  ],
  forbids: [
    { pattern: /^attacks cannot cause bleeding/i, example: 'Attacks cannot cause Bleeding' },
  ],
} as const satisfies SourceRule;

const MARKS = "Alchemist's Mark, Assassin's Mark, Poacher's Mark, Sniper's Mark, Warlord's Mark";

// PoB marks the enemy cursed by itself for a curse it calculates (CalcPerform.lua).
const CURSE = {
  gems: `Conductivity, Despair, Elemental Weakness, Enfeeble, Flammability, Frostbite, Punishment, Temporal Chains, Vulnerability, ${MARKS}`,
  lines: [CURSES_ENEMIES],
  forbids: [{ pattern: /^cannot inflict curses/i, example: 'Cannot inflict Curses' }],
  pobCounts: 'all',
} as const satisfies SourceRule;

const EXPOSES_TO_ALL = {
  pattern: /^inflict fire, cold and lightning exposure on enemies/i,
  example:
    'Inflict Fire, Cold and Lightning Exposure on Enemies when you Suppress their Spell Damage',
} as const satisfies LinePattern;

const WARCRY = {
  gems: "Ancestral Cry, Battlemage's Cry, Enduring Cry, General's Cry, Infernal Cry, Intimidating Cry, Rallying Cry, Seismic Cry, Vengeful Cry",
} as const satisfies SourceRule;

export const SOURCES_POE1: SourceTable = {
  usePowerCharges: POWER_CHARGE,
  overridePowerCharges: { ...POWER_CHARGE, needs: 'usePowerCharges' },
  useFrenzyCharges: FRENZY_CHARGE,
  overrideFrenzyCharges: { ...FRENZY_CHARGE, needs: 'useFrenzyCharges' },
  useEnduranceCharges: ENDURANCE_CHARGE,
  overrideEnduranceCharges: { ...ENDURANCE_CHARGE, needs: 'useEnduranceCharges' },
  conditionGainedPowerChargeRecently: POWER_CHARGE,
  conditionGainedFrenzyChargeRecently: FRENZY_CHARGE,

  conditionEnemyShocked: { ...SHOCK, pobCountsGems: 'Summon Skitterbots' },
  conditionShockedEnemyRecently: SHOCK,
  conditionEnemyIgnited: IGNITE,
  conditionIgnitedEnemyRecently: IGNITE,
  conditionEnemyChilled: { ...CHILL, pobCountsGems: CHILLING_AREAS },
  conditionEnemyChilledEffect: { ...CHILL, needs: 'conditionEnemyChilled' },
  conditionChilledEnemyRecently: CHILL,
  conditionEnemyFrozen: FREEZE,
  conditionFrozenEnemyRecently: FREEZE,
  conditionEnemyPoisoned: POISON,
  conditionPoisonedEnemyRecently: POISON,
  conditionEnemyBleeding: BLEED,
  conditionEnemyCursed: CURSE,
  conditionCursedEnemyRecently: { ...CURSE, pobCounts: 'lines' },
  conditionCastMarkRecently: { gems: MARKS },

  conditionEnemyFireExposure: {
    gems: 'Scorching Ray',
    maybeGems: 'Pyroclast Mine, Pyroclast Mine of Sabotage, Wave of Conviction',
    supports: 'Elemental Army, Awakened Fire Penetration',
    maybeLines: [EXPOSES],
    lines: [
      EXPOSES_TO_ALL,
      {
        pattern: /^(?:\d+% chance to )?inflict fire exposure on hit/i,
        example: 'Inflict Fire Exposure on Hit, applying -11% to Fire Resistance',
      },
    ],
  },
  conditionEnemyColdExposure: {
    gems: 'Frost Bomb',
    maybeGems: 'Hydrosphere, Wave of Conviction',
    supports: 'Elemental Army, Awakened Cold Penetration',
    maybeLines: [EXPOSES],
    lines: [
      EXPOSES_TO_ALL,
      {
        pattern: /^(?:\d+% chance to )?inflict cold exposure on hit/i,
        example: 'Inflict Cold Exposure on Hit, applying -11% to Cold Resistance',
      },
    ],
  },
  conditionEnemyLightningExposure: {
    maybeGems: 'Hydrosphere, Wave of Conviction',
    supports: 'Elemental Army, Awakened Lightning Penetration',
    maybeLines: [EXPOSES],
    lines: [
      EXPOSES_TO_ALL,
      {
        pattern: /^(?:\d+% chance to )?inflict lightning exposure on hit/i,
        example: 'Inflict Lightning Exposure on Hit, applying -11% to Lightning Resistance',
      },
    ],
  },

  buffOnslaught: {
    gems: 'Frenzy of Onslaught',
    lines: [
      {
        pattern: /^(?:\d+% chance to )?gain onslaught\b/i,
        example: '10% chance to gain Onslaught for 4 seconds on Kill',
      },
      {
        pattern: /^you (?:gain|have) onslaught\b/i,
        example: 'You gain Onslaught for 4 seconds on Kill',
      },
      { pattern: /^onslaught\b/i, example: 'Onslaught' },
    ],
    maybeLines: [GRANTS_ONSLAUGHT],
    pobCounts: 'lines',
  },
  multiplierRage: {
    gems: 'Vengeful Cry, Cleave of Rage, Chain Hook, Chain Hook of Trarthus',
    maybeGems: "Warlord's Mark",
    supports: 'Rage',
    lines: [{ pattern: /^gain \d+ rage\b/i, example: 'Gain 1 Rage on Melee Hit' }],
    maybeLines: [GRANTS_RAGE],
    play: [0, 10, 20, 30],
    temporary: true,
  },
  multiplierWitheredStackCount: {
    gems: 'Wither, Toxic Rain of Withering, Withering Step',
    maybeGems:
      'Poisonous Concoction, Poisonous Concoction of Bouncing, Summon Chaos Golem of the Maelström',
    supports: 'Withering Touch',
    lines: [
      {
        pattern: /^\d+% chance to inflict withered\b/i,
        example: '13% chance to inflict Withered for 2 seconds on Hit',
      },
    ],
    play: [0, 5, 10, 15],
  },

  conditionUsedWarcryRecently: WARCRY,
  conditionUsedWarcryInPast8Seconds: WARCRY,
  multiplierWarcryUsedRecently: { ...WARCRY, play: [1, 2, 3] },

  conditionKilledRecently: ONLY_PLAY,
  conditionHitRecently: ONLY_PLAY,
  conditionCritRecently: ONLY_PLAY,
  conditionNonCritRecently: ONLY_PLAY,
  conditionBeenHitRecently: ONLY_PLAY,
  conditionStunnedRecently: ONLY_PLAY,
  conditionUsedSkillRecently: ONLY_PLAY,
  conditionMoving: ONLY_PLAY,
  conditionFullLife: ONLY_PLAY,
  conditionEnemyFullLife: ONLY_PLAY,
  conditionEnemyLowLife: ONLY_PLAY,
  enemyIsBoss: { play: 'choices' },
} as const;
