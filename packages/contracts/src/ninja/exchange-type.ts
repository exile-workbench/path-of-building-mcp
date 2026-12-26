// NinjaExchangeType (S8 R1): the 15 poe.ninja PoE2 exchange overview types, in the table order a pass downloads them.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** Table order, Currency first: a pass downloads in this order and stores its overviews in it. */
type NinjaExchangeTypes = readonly [
  'Currency',
  'Fragments',
  'Abyss',
  'UncutGems',
  'LineageSupportGems',
  'Essences',
  'SoulCores',
  'Idols',
  'Runes',
  'Ritual',
  'Expedition',
  'Delirium',
  'Breach',
  'Verisium',
  'Forgemarks',
];

export type NinjaExchangeType = NinjaExchangeTypes[number];

export const NINJA_EXCHANGE_TYPES: NinjaExchangeTypes = [
  'Currency',
  'Fragments',
  'Abyss',
  'UncutGems',
  'LineageSupportGems',
  'Essences',
  'SoulCores',
  'Idols',
  'Runes',
  'Ritual',
  'Expedition',
  'Delirium',
  'Breach',
  'Verisium',
  'Forgemarks',
] as const;

const ninjaExchangeTypeRaw = z.enum(NINJA_EXCHANGE_TYPES);
export const NinjaExchangeTypeSchema: z.ZodType<NinjaExchangeType> =
  ninjaExchangeTypeRaw satisfies SameType<NinjaExchangeType, typeof ninjaExchangeTypeRaw>;
