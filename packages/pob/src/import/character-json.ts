// The object PoB's own import reads, by game (S43 R4, R5): what is checked of it and what goes through as it came. PoE2's shape is read from PoB 2's importer and proven on GGG's answer of 17.12.2026 (1.0.0c).
import { z } from 'zod';

type Rest = { readonly [key: string]: unknown };

/** A gem, a rune or a jewel in a socket. */
export type Thing = Rest & {
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly typeLine?: string | undefined;
  readonly baseType?: string | undefined;
  readonly inventoryId?: string | undefined;
  readonly abyssJewel?: boolean | undefined;
  readonly properties?: readonly unknown[] | null | undefined;
};

/** An item, a jewel of the tree, or a skill of PoE2 with its supports. */
export type Item = Thing & { readonly socketedItems?: readonly Thing[] | undefined };

// PHP writes an empty map as an empty list.
type GggMap = Readonly<Record<string, unknown>> | readonly unknown[];

type Character = Rest & {
  readonly name: string;
  readonly class: string;
  readonly level: number;
  readonly league: string;
  readonly equipment: readonly Item[];
  /** The jewels in the sockets of the tree. */
  readonly jewels: readonly Item[];
};

export type Poe1Character = Character & {
  readonly guardian?: readonly Item[] | null | undefined;
  readonly passives: Rest &
    Readonly<Record<'hashes' | 'hashes_ex', readonly number[]>> &
    Readonly<Record<'mastery_effects' | 'skill_overrides' | 'jewel_data', GggMap>>;
};

export type Poe2Character = Character & {
  readonly skills: readonly Item[];
  /** What his Squire wears. Read by PoB's importer, seen in no answer of GGG yet. */
  /** Null = the JSON has one and it is no list of items: its shape was never seen (S43 R7a). */
  readonly squire?: readonly Item[] | null | undefined;
  readonly passives: Rest &
    Readonly<Record<'quest_stats', readonly string[]>> &
    Readonly<Record<'skill_overrides' | 'jewel_data', GggMap>> & {
      readonly hashes: readonly number[];
      /** The passives of one weapon set, by 'set1', 'set2'. */
      readonly specialisations: Readonly<Record<string, readonly number[]>> | readonly never[];
    };
};

const text = z.string().optional();
const thingShape = {
  id: text,
  name: text,
  typeLine: text,
  baseType: text,
  inventoryId: text,
  abyssJewel: z.boolean().optional(),
  properties: z.array(z.unknown()).nullish(),
} as const;
const ThingSchema: z.ZodType<Thing> = z.looseObject(thingShape);
const ItemSchema: z.ZodType<Item> = z.looseObject({
  ...thingShape,
  socketedItems: z.array(ThingSchema).optional(),
});

const IdsSchema = z.array(z.int());
const MapSchema: z.ZodType<GggMap> = z.union([
  z.record(z.string(), z.unknown()),
  z.array(z.unknown()),
]);

const characterShape = {
  name: z.string().min(1),
  class: z.string().min(1),
  level: z.int().min(1).max(100),
  league: z.string(),
  equipment: z.array(ItemSchema),
  jewels: z.array(ItemSchema),
} as const;

export const Poe1CharacterSchema: z.ZodType<Poe1Character> = z.looseObject({
  ...characterShape,
  guardian: z.array(ItemSchema).nullish(),
  passives: z.looseObject({
    hashes: IdsSchema,
    hashes_ex: IdsSchema,
    mastery_effects: MapSchema,
    skill_overrides: MapSchema,
    jewel_data: MapSchema,
  }),
});

export const Poe2CharacterSchema: z.ZodType<Poe2Character> = z.looseObject({
  ...characterShape,
  skills: z.array(ItemSchema),
  squire: z.array(ItemSchema).nullish().catch(null),
  passives: z.looseObject({
    hashes: IdsSchema,
    specialisations: z.union([z.record(z.string(), IdsSchema), z.array(z.never())]),
    skill_overrides: MapSchema,
    quest_stats: z.array(z.string()),
    jewel_data: MapSchema,
  }),
});
