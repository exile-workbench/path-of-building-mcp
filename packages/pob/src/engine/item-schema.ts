// The shape facts.lua gives an item, worn or not (S41 "An item as data"), checked on its way out of the engine.
import { z } from 'zod';
import { itemIdOf } from '../items/item-id.ts';
import type { EquippedItem, SpareItem } from './protocol.ts';

const LineSchema = z.object({
  text: z.string(),
  section: z.string(),
  understood: z.boolean(),
  marks: z.array(z.enum(['crafted', 'fractured', 'desecrated', 'mutated'])),
});

const WeaponSchema = z.object({
  physicalDps: z.number(),
  elementalDps: z.number(),
  chaosDps: z.number(),
  totalDps: z.number(),
  attacksPerSecond: z.number(),
  critChance: z.number(),
});

const itemFields = {
  text: z.string(),
  name: z.string(),
  base: z.string(),
  rarity: z.string(),
  type: z.string(),
  subType: z.string().nullable(),
  tags: z.array(z.string()),
  lines: z.array(LineSchema),
  itemLevel: z.number().nullable(),
  quality: z.number().nullable(),
  sockets: z.union([
    z.array(z.strictObject({ rune: z.string().nullable() })),
    z.array(z.strictObject({ colour: z.string(), group: z.number() })),
  ]),
  jewelSockets: z.number(),
  states: z.array(z.enum(['corrupted', 'mirrored', 'sanctified', 'split', 'synthesised'])),
  influences: z.array(z.string()),
  requires: z.object({ level: z.number(), str: z.number(), dex: z.number(), int: z.number() }),
  weapon: WeaponSchema.nullable(),
} as const;

// Lua has no SHA-256, so the id of an item is made here, where its text arrives.
const withId = <Item extends { readonly text: string }>(
  item: Item,
): Item & { readonly id: string } => ({
  ...item,
  id: itemIdOf(item.text),
});

export const ItemSchema: z.ZodType<EquippedItem> = z
  .object({
    ...itemFields,
    slot: z.string(),
    use: z.enum(['on', 'switched-off', 'other-weapon-set', 'disabled', 'over-limit', 'no-slot']),
    useCause: z.string().nullable(),
  })
  .transform(withId);

export const SpareItemSchema: z.ZodType<SpareItem> = z
  .object({ ...itemFields, slot: z.null(), use: z.literal('not-worn'), useCause: z.null() })
  .transform(withId);
