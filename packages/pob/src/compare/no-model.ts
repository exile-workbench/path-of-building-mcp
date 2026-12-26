// Lines with which PoB's answer is not the game's (S41 R16, T4.3), as data per game: effects it has no model for, and lines that look unread and are not.
import type { Game } from '@exile-workbench/contracts';
import { OVERKILL } from '../answers/not-counted.ts';

/** A wording of PoB's data. `example` is one of its lines: a test finds it in `Data/ModCache.lua` and holds it against `pattern`. */
export type UnmodelledEffect = {
  readonly pattern: RegExp;
  readonly example: string;
  /** What the game does and PoB does not count. */
  readonly what: string;
};

const SHARED_EFFECTS = [
  {
    pattern: /\byou gain its modifiers\b|\bto gain its modifiers\b/i,
    example: 'When you Kill a Rare monster, you gain its Modifiers for 60 seconds',
    what: 'modifiers taken from a monster',
  },
  {
    pattern: /^reflects [\d.]+ physical damage to melee attackers$/i,
    example: 'Reflects 30 Physical Damage to Melee Attackers',
    what: 'damage reflected to attackers',
  },
  {
    pattern: /^creates (?:consecrated|chilled) ground on use$/i,
    example: 'Creates Consecrated Ground on Use',
    what: 'ground a flask or charm leaves behind',
  },
] as const satisfies readonly UnmodelledEffect[];

const EFFECTS_POE1 = [
  {
    pattern: /\b(?:projectiles|points|arrows)\b.*\breturn to you\b/i,
    example: 'Projectiles Return to you',
    what: 'projectiles that come back and hit again',
  },
] as const satisfies readonly UnmodelledEffect[];

const EFFECTS_POE2 = [
  OVERKILL,
  {
    pattern: /\b(?:projectiles|arrows) return if\b/i,
    example: 'Attack Projectiles Return if they Pierced at least 3 times',
    what: 'projectiles that come back and hit again',
  },
] as const satisfies readonly UnmodelledEffect[];

const OF_THE_ITEM = 'it says what can be made of the item, nothing it does';
const BUILT_IN = 'PoB counts it while it builds the item or the tree';

/** A line without a modifier of its own that leaves no number wrong. */
type HandledLine = Pick<UnmodelledEffect, 'pattern' | 'example'> & {
  /** Why no number is wrong without it. */
  readonly reason: string;
};

const SHARED_HANDLED = [
  // Though the line itself reads as unknown (E11).
  {
    pattern: /^reflects opposite ring\b/i,
    example: 'Reflects opposite Ring',
    reason: 'PoB copies the other ring',
  },
  {
    pattern: /^[+-]?\d+ (?:prefix|suffix) modifiers? allowed$/i,
    example: '+1 Suffix Modifier allowed',
    reason: OF_THE_ITEM,
  },
  { pattern: /^historic$/i, example: 'Historic', reason: OF_THE_ITEM },
  { pattern: /^extra gore$/i, example: 'Extra gore', reason: 'it is a thing to look at' },
  {
    pattern: /\bmodifier magnitudes(?: are doubled)?$/i,
    example: 'Implicit Modifier magnitudes are doubled',
    reason: BUILT_IN,
  },
  {
    pattern: /^passives (?:in radius|affected) are conquered by\b/i,
    example: 'Passives in radius are Conquered by the Kalguur',
    reason: BUILT_IN,
  },
] as const satisfies readonly HandledLine[];

const HANDLED_POE1 = [
  { pattern: /^can be anointed$/i, example: 'Can be Anointed', reason: OF_THE_ITEM },
  {
    pattern: /^can have .+ enchantment modifiers?$/i,
    example: 'Can have 3 additional Enchantment Modifiers',
    reason: OF_THE_ITEM,
  },
  {
    pattern: /^cannot roll\b.*\bmodifiers\b/i,
    example: 'Cannot roll Caster Modifiers',
    reason: OF_THE_ITEM,
  },
  {
    pattern: /^all sockets are white$/i,
    example: 'All Sockets are White',
    reason: OF_THE_ITEM,
  },
  {
    pattern: /^has a\b.*\bcrucible passive skill tree\b/i,
    example: 'Has a Crucible Passive Skill Tree',
    reason: OF_THE_ITEM,
  },
] as const satisfies readonly HandledLine[];

const HANDLED_POE2 = [
  {
    pattern: /^insufficient mana doesn't prevent your\b/i,
    example: "Insufficient Mana doesn't prevent your Sword Skills",
    reason: 'it lets a skill be used without mana and changes no number',
  },
  {
    pattern: /^can have .+ instilled modifiers?$/i,
    example: 'Can have 3 additional Instilled Modifiers',
    reason: OF_THE_ITEM,
  },
  {
    pattern: /^can be modified while corrupted$/i,
    example: 'Can be modified while Corrupted',
    reason: OF_THE_ITEM,
  },
  {
    pattern: /^catalysts can be applied to this item$/i,
    example: 'Catalysts can be applied to this item',
    reason: OF_THE_ITEM,
  },
] as const satisfies readonly HandledLine[];

// The lines of support gems that say nothing of damage, pool or cost. Every other unread line of a support is a gap, and
// so is one in doubt: control of monsters (pin, flee, taunt), a time something lasts, an area, a limit, a thing needed.
const GEMS_POE1 = [
  {
    pattern: /^this gem gains \d+% increased experience$/i,
    example: 'This Gem gains 100% increased Experience',
    reason: 'it is how fast the gem levels',
  },
  {
    pattern: /^supported skills have \d+% increased chaining range$/i,
    example: 'Supported Skills have 10% increased Chaining range',
    reason: 'it is how far away the next target can be',
  },
  {
    pattern: /^extra targets for supported skills can be found \d+% further away$/i,
    example: 'Extra Targets for Supported Skills can be found 15% further away',
    reason: 'it is how far away the next target can be',
  },
  {
    pattern:
      /^minions from supported skills (?:are aggressive|are defensive|always target the prey if possible)$/i,
    example: 'Minions from Supported Skills always target the Prey if possible',
    reason: 'it is whom a minion goes for',
  },
  {
    pattern: /^using supported skills is instant$/i,
    example: 'Using Supported Skills is Instant',
    reason: 'the skills it supports are auras, put on once',
  },
  {
    // The two stats under the line have a modifier, the one it is shown by has none (`SupportSwiftbrand` in `Data/Skills/sup_int.lua`).
    pattern: /^supported skills have \d+% less attached duration$/i,
    example: 'Supported Skills have 65% less Attached Duration',
    reason: 'PoB counts it by another stat of the gem',
  },
] as const satisfies readonly HandledLine[];

const GEMS_POE2 = [
  {
    pattern: /^remnants created by supported skills can be collected from \d+% further away$/i,
    example: 'Remnants created by Supported Skills can be collected from 40% further away',
    reason: 'it is how far one has to walk',
  },
  {
    pattern: /^supported grenade skills stop where they initially land$/i,
    example: 'Supported Grenade Skills stop where they initially land',
    reason: 'it is where the grenade lies',
  },
  {
    pattern: /^your skills target minions from supported skills within \d+ metres? if possible$/i,
    example: 'Your Skills target Minions from Supported Skills within 6 metres if possible',
    reason: 'it is whom a skill goes for',
  },
] as const satisfies readonly HandledLine[];

/** The effects of a game PoB has no model for. */
export const unmodelledEffects = (game: Game): readonly UnmodelledEffect[] => [
  ...SHARED_EFFECTS,
  ...(game === 'poe1' ? EFFECTS_POE1 : EFFECTS_POE2),
];

/** The lines of support gems that leave no number wrong. */
export const handledGemLines = (game: Game): readonly HandledLine[] =>
  game === 'poe1' ? GEMS_POE1 : GEMS_POE2;

/** Every line of a game without a modifier of its own that leaves no number wrong. */
export const handledLines = (game: Game): readonly HandledLine[] => [
  ...SHARED_HANDLED,
  ...(game === 'poe1' ? HANDLED_POE1 : HANDLED_POE2),
  ...handledGemLines(game),
];
