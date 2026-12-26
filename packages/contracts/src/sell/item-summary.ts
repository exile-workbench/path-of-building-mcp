// ItemSummary and itemSummaryOf (S15b R2): the label, dim type line and mod lines the Sell screens show for a trade2 item, read from an unknown value without throwing.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

export type ItemSummary = {
  readonly label: string;
  /** The type line under a named item, null when the label is the type line itself. */
  readonly sub: string | null;
  readonly mods: readonly string[];
};

const itemSummaryRaw = z.strictObject({
  label: z.string(),
  sub: z.string().nullable(),
  mods: z.array(z.string()),
});
export const ItemSummarySchema: z.ZodType<ItemSummary> = itemSummaryRaw satisfies SameType<
  ItemSummary,
  typeof itemSummaryRaw
>;

/** The seven mod arrays of a trade2 item (`trade2/fetch.ts`), in the order a summary lists them. */
const MOD_KEYS = [
  'enchantMods',
  'runeMods',
  'implicitMods',
  'fracturedMods',
  'explicitMods',
  'desecratedMods',
  'craftedMods',
] as const;

const lines = z.array(z.unknown()).optional().catch(undefined);
const text = z.string().optional().catch(undefined);

// The members a summary reads, each one that fails its type read as absent.
const ItemReadSchema = z.looseObject({
  name: text,
  typeLine: text,
  baseType: text,
  ...Object.fromEntries(MOD_KEYS.map((key) => [key, lines])),
});

const DescribedSchema = z.looseObject({ description: z.string() });

// A string line as it is, an object line its description, any other line nothing.
const lineText = (line: unknown): string[] => {
  if (typeof line === 'string') {
    return [line];
  }
  const described = DescribedSchema.safeParse(line);
  return described.success ? [described.data.description] : [];
};

const nonEmpty = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value;

/** The summary of `item`: label name, else type line, else base type, else `fallback`. Never throws. */
export const itemSummaryOf = (item: unknown, fallback: string): ItemSummary => {
  const read = ItemReadSchema.safeParse(item);
  if (!read.success) {
    return { label: fallback, sub: null, mods: [] };
  }
  const value: Readonly<Record<string, unknown>> = read.data;
  const name = nonEmpty(read.data.name);
  const typeLine = nonEmpty(read.data.typeLine);
  const label = name ?? typeLine ?? nonEmpty(read.data.baseType) ?? fallback;
  const sub = name !== undefined && typeLine !== undefined && typeLine !== name ? typeLine : null;
  const mods = MOD_KEYS.flatMap((key) => {
    const entries = value[key];
    return Array.isArray(entries) ? entries.flatMap(lineText) : [];
  });
  return { label, sub, mods };
};
