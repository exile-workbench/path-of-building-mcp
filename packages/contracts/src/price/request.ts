// PriceRequest: the strict body of POST /price (S1 R11). The league is the daemon's one configured league, never a request member.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { parseJson } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

export const MAX_PRICE_REQUEST_BYTES = 1048576;

/**
 * TS-MOD-26: the longest item text a parser takes, in characters. The corpora's longest copy is 1395 characters
 * (PoE1, game-data fixtures poe1/rung0.json; PoE2's is 1366): over eleven times that, far under the body cap.
 */
export const MAX_ITEM_TEXT_LENGTH = 16_384;
export const ITEM_TEXT_TOO_LONG: string = `itemText is longer than ${String(MAX_ITEM_TEXT_LENGTH)} characters`;

/** The item text a parser takes: POST /price's and the agent price ask's one schema. */
export const boundedItemText: z.ZodString = z
  .string()
  .max(MAX_ITEM_TEXT_LENGTH, { error: ITEM_TEXT_TOO_LONG });

type PriceRequestMembers = {
  readonly itemText: string;
  readonly refresh?: boolean;
  readonly unidUnique?: string;
};

/** S25 R10 (X77): a union on `game`, each game with its own units; the other members are the same in both. */
export type PriceRequest =
  | (PriceRequestMembers & { readonly game: 'poe2'; readonly unit: 'exalted' | 'chaos' })
  | (PriceRequestMembers & { readonly game: 'poe1'; readonly unit: 'chaos' | 'divine' });

/** The `poe2` branch of PriceRequest: what the PoE2 price path and its doors take until S23 (fix-round W5). */
export type Poe2PriceRequest = Extract<PriceRequest, { readonly game: 'poe2' }>;

const members = {
  itemText: boundedItemText.min(1),
  refresh: z.boolean().exactOptional(),
  unidUnique: z.string().min(1).max(200).exactOptional(),
} as const;

const priceRequestRaw = z.discriminatedUnion('game', [
  z.strictObject({ game: z.literal('poe2'), unit: z.enum(['exalted', 'chaos']), ...members }),
  z.strictObject({ game: z.literal('poe1'), unit: z.enum(['chaos', 'divine']), ...members }),
]);
export const PriceRequestSchema: z.ZodType<PriceRequest> = priceRequestRaw satisfies SameType<
  PriceRequest,
  typeof priceRequestRaw
>;

const SCHEMA_NAME = 'PriceRequest';

/** Parses a POST /price body: over 1048576 UTF-8 bytes is refused before any JSON parse, the route answers it bad-request. */
export const parsePriceRequestText = (body: string): Result<PriceRequest, ContractViolation> => {
  const bytes = new TextEncoder().encode(body).byteLength;
  if (bytes > MAX_PRICE_REQUEST_BYTES) {
    return {
      ok: false,
      error: {
        kind: 'contract',
        schema: SCHEMA_NAME,
        issues: [
          {
            path: [],
            message: `the body is ${String(bytes)} bytes, over the ${String(MAX_PRICE_REQUEST_BYTES)}-byte limit`,
          },
        ],
      },
    };
  }
  return parseJson(body, PriceRequestSchema, SCHEMA_NAME);
};
