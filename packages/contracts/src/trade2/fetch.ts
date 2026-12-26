// Trade2FetchAnswer and Trade2Listing: the loose answer of GET /api/trade2/fetch, and parseTrade2Fetch with the error body first.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import {
  CurrencyIdSchema,
  ListingIdSchema,
  type CurrencyId,
  type ListingId,
} from '../common/ids.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import type { TradeErrorBody } from './error-body.ts';
import { parseTrade2Answer } from './error-first.ts';

// trade2 fetches at most 10 ids per call (verified live 12.08.2026, pricer wiki `trade-api/endpoints.md`).
const MAX_FETCH_ENTRIES = 10;

/** A mod line: the PoE1 string, or the PoE2 object with its description. */
export type Trade2ModLine =
  | string
  | {
      readonly description: string;
      readonly hash?: string;
      readonly mods?: readonly Readonly<Record<string, unknown>>[];
      readonly [member: string]: unknown;
    };

export type Trade2ListingPrice = {
  readonly type: string;
  readonly amount: number;
  readonly currency: CurrencyId;
  readonly [member: string]: unknown;
};

export type Trade2ListingAccount = {
  readonly name: string;
  /** null, false or an object naming the league: any JSON value. */
  readonly online?: unknown;
  readonly [member: string]: unknown;
};

/** `listing` of a fetched entry. A sparse listing has no price, account or indexed stamp. */
export type Trade2ListingOffer = {
  readonly indexed?: string;
  readonly price?: Trade2ListingPrice;
  readonly fee?: number;
  readonly account?: Trade2ListingAccount;
  readonly [member: string]: unknown;
};

export type Trade2Item = {
  readonly identified?: boolean;
  readonly rarity?: string;
  readonly name?: string;
  readonly typeLine?: string;
  readonly baseType?: string;
  readonly league?: string;
  readonly realm?: string;
  readonly ilvl?: number;
  readonly implicitMods?: readonly Trade2ModLine[];
  readonly explicitMods?: readonly Trade2ModLine[];
  readonly runeMods?: readonly Trade2ModLine[];
  readonly craftedMods?: readonly Trade2ModLine[];
  readonly enchantMods?: readonly Trade2ModLine[];
  readonly fracturedMods?: readonly Trade2ModLine[];
  readonly desecratedMods?: readonly Trade2ModLine[];
  readonly [member: string]: unknown;
};

/** One fetched entry. Only the members the client reads are typed, every other member passes through. */
export type Trade2Listing = {
  readonly id: ListingId;
  readonly listing: Trade2ListingOffer;
  readonly item: Trade2Item;
  readonly [member: string]: unknown;
};

/** `result` keeps GGG's order. A `null` entry is a listing gone between search and fetch, kept in place. */
export type Trade2FetchAnswer = {
  readonly result: readonly (Trade2Listing | null)[];
  readonly [member: string]: unknown;
};

const ModLineSchema = z.union([
  z.string(),
  z.looseObject({
    description: z.string(),
    hash: z.string().exactOptional(),
    mods: z.array(z.looseObject({})).exactOptional(),
  }),
]);

const modLines = () => z.array(ModLineSchema).exactOptional();

const PriceSchema = z.looseObject({
  type: z.string(),
  amount: z.number().min(0),
  currency: CurrencyIdSchema,
});

const AccountSchema = z.looseObject({
  name: z.string(),
  online: z.unknown().exactOptional(),
});

const ListingOfferSchema = z.looseObject({
  indexed: z.iso.datetime({ offset: true }).exactOptional(),
  price: PriceSchema.exactOptional(),
  fee: z.number().min(0).exactOptional(),
  account: AccountSchema.exactOptional(),
});

const ItemSchema = z.looseObject({
  identified: z.boolean().exactOptional(),
  rarity: z.string().exactOptional(),
  name: z.string().exactOptional(),
  typeLine: z.string().exactOptional(),
  baseType: z.string().exactOptional(),
  league: z.string().exactOptional(),
  realm: z.string().exactOptional(),
  ilvl: z.int().exactOptional(),
  implicitMods: modLines(),
  explicitMods: modLines(),
  runeMods: modLines(),
  craftedMods: modLines(),
  enchantMods: modLines(),
  fracturedMods: modLines(),
  desecratedMods: modLines(),
});

const trade2ListingRaw = z.looseObject({
  id: ListingIdSchema,
  listing: ListingOfferSchema,
  item: ItemSchema,
});
export const Trade2ListingSchema: z.ZodType<Trade2Listing> = trade2ListingRaw satisfies SameType<
  Trade2Listing,
  typeof trade2ListingRaw
>;

// `.nullable()` keeps a listing's own issue paths; a union with null would report the entry only.
const trade2FetchAnswerRaw = z.looseObject({
  result: z.array(Trade2ListingSchema.nullable()).max(MAX_FETCH_ENTRIES),
});
export const Trade2FetchAnswerSchema: z.ZodType<Trade2FetchAnswer> =
  trade2FetchAnswerRaw satisfies SameType<Trade2FetchAnswer, typeof trade2FetchAnswerRaw>;

/** Parses a fetch answer: a trade error body, the answer, or a violation of `Trade2FetchAnswer`. */
export const parseTrade2Fetch = (
  raw: unknown,
): Result<Trade2FetchAnswer | TradeErrorBody, ContractViolation> =>
  parseTrade2Answer(Trade2FetchAnswerSchema, 'Trade2FetchAnswer', raw);
