// The shape of what `explain.lua` read off PoB (S44 R1 to R3), checked on its way out of the engine.
import { z } from 'zod';
import type { OffLine, ReadLine, ReadSource, ReadValues } from './explain-request.ts';

const DIGITS = /^-?\d+(?:\.\d+)?$/u;

// z.number() refuses the infinite PoB answers (T11.1). PoB holds a few numbers as a text of digits and counts with them.
const NumberSchema = z
  .custom<number | string>(
    (value) => typeof value === 'number' || (typeof value === 'string' && DIGITS.test(value)),
    'a number of PoB',
  )
  .transform(Number);
const ValueSchema = z.union([z.boolean(), NumberSchema]);

const SourceSchema: z.ZodType<ReadSource> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('item'),
    name: z.string(),
    slots: z.array(z.string()),
    lines: z.array(z.string()),
  }),
  z.strictObject({
    kind: z.literal('passive'),
    id: z.number(),
    name: z.string(),
    allocated: z.boolean(),
    givenBy: z.strictObject({ slot: z.string(), anoint: z.number().nullable() }).nullable(),
  }),
  z.strictObject({
    kind: z.literal('gem'),
    effect: z.string(),
    name: z.string(),
    placed: z.strictObject({ group: z.number(), place: z.number(), gem: z.string() }).nullable(),
  }),
  z.strictObject({ kind: z.literal('option'), option: z.string().nullable() }),
  z.strictObject({ kind: z.literal('typed'), title: z.string() }),
  z.strictObject({ kind: z.literal('quest'), place: z.string() }),
  z.strictObject({ kind: z.literal('character'), of: z.string() }),
  z.strictObject({ kind: z.literal('effect'), name: z.string() }),
  z.strictObject({ kind: z.literal('unnamed') }),
]);

const LineSchema: z.ZodType<ReadLine> = z.strictObject({
  value: ValueSchema,
  modifier: z.string(),
  depth: z.number(),
  digits: z.number().nullable(),
  source: SourceSchema,
  condition: z.string().nullable(),
  follows: z.array(z.string()),
});

const OffLineSchema: z.ZodType<OffLine> = z.strictObject({
  modifier: z.string(),
  source: SourceSchema,
  reason: z.discriminatedUnion('code', [
    z.strictObject({ code: z.literal('condition-off'), condition: z.string() }),
    z.strictObject({ code: z.literal('other-skills'), types: z.array(z.string()) }),
  ]),
});

const head = { id: z.string(), type: z.enum(['BASE', 'INC', 'MORE', 'OVERRIDE', 'FLAG']) } as const;
const read = {
  ...head,
  failed: z.null(),
  total: ValueSchema.nullable(),
  lines: z.array(LineSchema),
  off: z.array(OffLineSchema),
} as const;
const failed = { ...head, failed: z.string() } as const;
const label = { label: z.string() } as const;

export const ReadValuesSchema: z.ZodType<ReadValues> = z.strictObject({
  groups: z.array(z.union([z.strictObject(read), z.strictObject(failed)])),
  values: z.map(z.string(), ValueSchema),
  breakdowns: z.array(
    z.strictObject({
      name: z.string(),
      text: z.array(z.string()),
      groups: z.array(
        z.union([z.strictObject({ ...read, ...label }), z.strictObject({ ...failed, ...label })]),
      ),
      otherTypes: z.number(),
    }),
  ),
  notRead: z.array(z.strictObject({ of: z.string(), line: z.string(), rest: z.string() })),
});
