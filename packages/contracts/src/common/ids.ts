// Branded ids of S1 data and R3 (LeagueId, QueryId, ListingId, CurrencyId, ItemHash) and the Game, Family and Priority unions.
import { z } from 'zod';
import type { SameType } from './type-equal.ts';

export type Game = 'poe1' | 'poe2';

const gameRaw = z.enum(['poe1', 'poe2']);
export const GameSchema: z.ZodType<Game> = gameRaw satisfies SameType<Game, typeof gameRaw>;

/** The bank's own families (S2 R1): a closed list. */
export type BuiltInFamily =
  | 'search'
  | 'fetch'
  | 'exchange'
  | 'history'
  | 'trade-data'
  | 'ninja'
  | 'cdn'
  | 'stash-items'
  | 'character'
  | 'ninja-builds'
  | 'character-poe2';

const familyRaw = z.enum([
  'search',
  'fetch',
  'exchange',
  'history',
  'trade-data',
  'ninja',
  'cdn',
  'stash-items',
  'character',
  'ninja-builds',
  'character-poe2',
]);
/** S48 R23: a plugin's own family, `plugin.<plugin>.<name>`, declared at start. */
export type PluginFamily = `plugin.${string}.${string}`;

/** S48 R23: the plugin name (R1's form), then the family's own name in the same form. */
const PLUGIN_FAMILY = /^plugin\.[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/u;

export const isPluginFamily = (value: unknown): value is PluginFamily =>
  typeof value === 'string' && PLUGIN_FAMILY.test(value);

// The template keeps the shape in the JSON snapshot; the refine holds each part to the plugin name's form.
const pluginFamilyRaw = z
  .templateLiteral(['plugin.', z.string(), '.', z.string()])
  .refine(isPluginFamily, { error: 'not a plugin family name' });

export type Family = BuiltInFamily | PluginFamily;

const familyAny = z.union([familyRaw, pluginFamilyRaw]);
export const FamilySchema: z.ZodType<Family> = familyAny satisfies SameType<
  Family,
  typeof familyAny
>;
/**
 * S32 R11, S2: the trade API's path segment after `/api/trade/` or `/api/trade2/` and the family it spends, the one table
 * the daemon's sender books its own requests on and the extension's tap books the browser's answers on; any other
 * segment (`data`) and `/api/leagues` are `trade-data`.
 */
export const TRADE_PATH_FAMILY: {
  readonly search: 'search';
  readonly fetch: 'fetch';
  readonly exchange: 'exchange';
  readonly history: 'history';
} = {
  search: 'search',
  fetch: 'fetch',
  exchange: 'exchange',
  history: 'history',
} as const satisfies Readonly<Record<string, Family>>;

export type Priority = 'click' | 'agent' | 'background';

const priorityRaw = z.enum(['click', 'agent', 'background']);
export const PrioritySchema: z.ZodType<Priority> = priorityRaw satisfies SameType<
  Priority,
  typeof priorityRaw
>;

/** A run of control characters (\p{Cc}: C0, DEL and C1): the repo's one control-character class, safe for `test`. */
export const CONTROL_CHARACTERS: RegExp = /\p{Cc}+/u;
/** The same class with the global flag, for `replace` only: every run, not the first (a `test` here would keep state). */
export const CONTROL_CHARACTERS_ALL: RegExp = /\p{Cc}+/gu;
/** The one control-character rule of every contract string: true when `s` holds no C0, DEL or C1 control character. */
export const holdsNoControlCharacter = (s: string): boolean => !CONTROL_CHARACTERS.test(s);

export type LeagueId = string & z.$brand<'LeagueId'>;

/** S3's bounds (X5, X29): 1-100 characters, no control character, not `.` or `..`, no `/`, `\` or `%`. */
const leagueIdRaw = z
  .string()
  .min(1)
  .max(100)
  .refine(holdsNoControlCharacter, 'a league holds no control character')
  .refine((s) => s !== '.' && s !== '..', 'a league is not . or ..')
  .refine((s) => !/[/\\%]/.test(s), 'a league holds no /, \\ or %')
  .brand<'LeagueId'>();
export const LeagueIdSchema: z.core.$ZodBranded<z.ZodString, 'LeagueId'> =
  leagueIdRaw satisfies SameType<LeagueId, typeof leagueIdRaw>;

export type QueryId = string & z.$brand<'QueryId'>;

/** S3's longest query id (X5): the one owner of the bound, which a route that carries a query id reuses. */
const QUERY_ID_MAX_LENGTH = 4096;

/** S3's bounds (X5): 1-4096 characters, no control character. */
const queryIdRaw = z
  .string()
  .min(1)
  .max(QUERY_ID_MAX_LENGTH)
  .refine(holdsNoControlCharacter, 'a query id holds no control character')
  .brand<'QueryId'>();
export const QueryIdSchema: z.core.$ZodBranded<z.ZodString, 'QueryId'> =
  queryIdRaw satisfies SameType<QueryId, typeof queryIdRaw>;

export type ListingId = string & z.$brand<'ListingId'>;

/** The longest listing id: the pattern below is built from it, a route that carries listing ids reuses it. */
const LISTING_ID_MAX_LENGTH = 128;

const listingIdRaw = z
  .string()
  .regex(new RegExp(`^[A-Za-z0-9]{1,${String(LISTING_ID_MAX_LENGTH)}}$`))
  .brand<'ListingId'>();
export const ListingIdSchema: z.core.$ZodBranded<z.ZodString, 'ListingId'> =
  listingIdRaw satisfies SameType<ListingId, typeof listingIdRaw>;

/** The two id bounds as the package root exports them, for a route that carries either id (TS-MOD-26). */
export const ID_MAX_LENGTH: { readonly listingId: number; readonly queryId: number } = {
  listingId: LISTING_ID_MAX_LENGTH,
  queryId: QUERY_ID_MAX_LENGTH,
} as const;

export type CurrencyId = string & z.$brand<'CurrencyId'>;

/**
 * An open set: a slug of 1-64 code points, each a Latin lower-case letter, an ASCII digit or `-` (`chaos`,
 * `yuguls-orb-of-sacrifice`, `mórrigans-insight`), equal to its NFC and NFKC forms (S19 R11). The `v` flag matches
 * by code point and intersects the classes, so no other script's look-alike passes, and NFKC refuses fullwidth
 * letters and ligatures, which are Latin `Ll` too.
 */
const currencyIdRaw = z
  .string()
  .regex(/^[[\p{Ll}&&\p{Script=Latin}]0-9\-]{1,64}$/v)
  .refine(
    (s) => s === s.normalize('NFC') && s === s.normalize('NFKC'),
    'a currency id equals its NFC and NFKC forms',
  )
  .brand<'CurrencyId'>();
export const CurrencyIdSchema: z.core.$ZodBranded<z.ZodString, 'CurrencyId'> =
  currencyIdRaw satisfies SameType<CurrencyId, typeof currencyIdRaw>;

export type ItemHash = string & z.$brand<'ItemHash'>;

/** The lower-case hex sha1 of an item text, minted by `itemHash(text)` or parsed from a stored row. */
const itemHashRaw = z
  .string()
  .regex(/^[0-9a-f]{40}$/)
  .brand<'ItemHash'>();
export const ItemHashSchema: z.core.$ZodBranded<z.ZodString, 'ItemHash'> =
  itemHashRaw satisfies SameType<ItemHash, typeof itemHashRaw>;
