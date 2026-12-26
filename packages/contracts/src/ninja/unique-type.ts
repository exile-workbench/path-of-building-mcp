// NinjaUniqueType and NinjaType (S17 R1): the 8 poe.ninja PoE2 unique stash overview types, and the 23-type table a pass downloads.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { NINJA_EXCHANGE_TYPES, type NinjaExchangeType } from './exchange-type.ts';

type NinjaUniqueTypes = readonly [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels',
  'UniqueSanctumRelics',
  'UniqueTablets',
];

export type NinjaUniqueType = NinjaUniqueTypes[number];

/** Table order: the unique types follow the 15 exchange types. */
export const NINJA_UNIQUE_TYPES: NinjaUniqueTypes = [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels',
  'UniqueSanctumRelics',
  'UniqueTablets',
] as const;

export type NinjaType = NinjaExchangeType | NinjaUniqueType;

/** The 23 types in the order a pass downloads them: the 15 exchange types, then the 8 unique types. */
export const NINJA_TYPES: readonly [...typeof NINJA_EXCHANGE_TYPES, ...NinjaUniqueTypes] = [
  ...NINJA_EXCHANGE_TYPES,
  ...NINJA_UNIQUE_TYPES,
] as const;

const ninjaUniqueTypeRaw = z.enum(NINJA_UNIQUE_TYPES);
export const NinjaUniqueTypeSchema: z.ZodType<NinjaUniqueType> =
  ninjaUniqueTypeRaw satisfies SameType<NinjaUniqueType, typeof ninjaUniqueTypeRaw>;

const ninjaTypeRaw = z.enum(NINJA_TYPES);
export const NinjaTypeSchema: z.ZodType<NinjaType> = ninjaTypeRaw satisfies SameType<
  NinjaType,
  typeof ninjaTypeRaw
>;

export const isUniqueType = (t: NinjaType): t is NinjaUniqueType =>
  NINJA_UNIQUE_TYPES.some((u) => u === t);
