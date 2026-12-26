// The outputs that are better when they are lower (S41 R20b), by PoB's names over both games. A game that has no such output never shows one.

// The rows with `transform = -value` in `vendor/pob2/src/Modules/Data.lua:175-179` and `vendor/pob1/src/Modules/Data.lua:164-168`.
const TAKEN_HITS = [
  'PhysicalTakenHit',
  'LightningTakenHit',
  'ColdTakenHit',
  'FireTakenHit',
  'ChaosTakenHit',
] as const;

// Every row marked `lowerIsBetter` in PoB's sidebar, `src/Modules/BuildDisplayStats.lua` of both games.
const SIDEBAR = [
  'ManaCost',
  'ManaPercentCost',
  'ManaPerSecondCost',
  'ManaPercentPerSecondCost',
  'LifeCost',
  'LifePercentCost',
  'LifePerSecondCost',
  'LifePercentPerSecondCost',
  'ESCost',
  'ESPerSecondCost',
  'ESPercentCost',
  'ESPercentPerSecondCost',
  'WardCost',
  'WardPercentCost',
  'WardPerSecondCost',
  'RageCost',
  'RagePerSecondCost',
  'SoulCost',
  'WarcryCastTime',
  'HitTime',
  'ChannelTime',
  'ChannelTimeToTrigger',
  'TrapThrowingTime',
  'TrapCooldown',
  'MineLayingTime',
  'TotemPlacementTime',
  'ReloadTime',
  'Cooldown',
  'SealCooldown',
  'TimeMaxSeals',
  'ReqStr',
  'ReqDex',
  'ReqInt',
  'ReqOmni',
  'PvPTotalTakenHit',
  'TotalBuildDegen',
] as const;

export const BETTER_WHEN_LOWER: readonly string[] = [...TAKEN_HITS, ...SIDEBAR] as const;

/** A minion's output reads as the character's own. */
export const isBetterWhenLower = (output: string): boolean =>
  BETTER_WHEN_LOWER.includes(output.replace(/^Minion\./u, ''));
