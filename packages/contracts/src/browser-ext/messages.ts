// S32 R9, R14, X116: the content scripts' messages to the extension's worker, one member per kind, and the worker's answer to a hello. S33 R18 adds `search` (pobb.in), `ninja-prices` and `ninja-filter` (poe.ninja).
import { z } from 'zod';
import { GameSchema, holdsNoControlCharacter, type Game } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { chaosAmount, NINJA_UNITS, type StoredNinjaChoices } from './storage.ts';

/** What the pobb.in click landed on: an equipped slot, a tree jewel socket or a gem, the last two by index among `count` (R1). */
type SearchTarget =
  | { readonly slot: string }
  | { readonly socketIndex: number; readonly socketCount: number }
  | { readonly gemIndex: number; readonly gemCount: number };

/**
 * One loadout `<select>` of the pobb.in page: its name, the selected option's text and every option's text in page
 * order; the worker picks the select whose options match the build's set titles (R1, `pts: src/lib/search.ts:131-160`).
 */
type PageSelect = {
  readonly name: string;
  readonly value: string;
  readonly options: readonly string[];
};

export type ExtMessage =
  | {
      readonly kind: 'hello';
      readonly page: 'trade' | 'trade2' | 'pobbin';
    }
  | {
      readonly kind: 'search';
      readonly game: Game;
      readonly buildId: string;
      /** The user of a user paste, `https://pobb.in/u/<user>/<buildId>` (`pts: src/lib/slots.ts:9-19`). */
      readonly user?: string | undefined;
      readonly target: SearchTarget;
      readonly selects: readonly PageSelect[];
    }
  | { readonly kind: 'ninja-prices'; readonly tab: string; readonly leagueSlug: string }
  | {
      readonly kind: 'ninja-filter';
      readonly tab: string;
      readonly leagueSlug: string;
      /** The ticked names of the tab, most valuable first; the worker builds the regex over the tab's whole list. */
      readonly selected: readonly string[];
      /** The modal's choices, written to `ew.ninjaFilter` by the worker (S32 R9: no storage in a content script). */
      readonly choices: StoredNinjaChoices;
    };

// Bounds (the spec names none): the tightest the old extension's real values fit. A slot is one of
// SLOT_MAP's names (longest `Weapon 1 Swap`, 13); a tab one of its 47 lower-case slugs (longest 20); a tree has far
// fewer than 64 jewel sockets and a skill set far fewer than 128 gems; a select's text is a set title.
const label = (min: number, max: number): z.ZodString =>
  z
    .string()
    .min(min)
    .max(max)
    .refine(holdsNoControlCharacter, 'a label holds no control character');

// A count is 1..max and its index lies below it.
const searchTargetRaw = z.union([
  z.strictObject({ slot: label(1, 32) }),
  z
    .strictObject({ socketIndex: z.int().min(0).max(63), socketCount: z.int().min(1).max(64) })
    .refine((t) => t.socketIndex < t.socketCount, 'socketIndex is below socketCount'),
  z
    .strictObject({ gemIndex: z.int().min(0).max(127), gemCount: z.int().min(1).max(128) })
    .refine((t) => t.gemIndex < t.gemCount, 'gemIndex is below gemCount'),
]);

// A set title is one PoB line; a build has far fewer than 64 sets of one kind.
const pageSelectRaw = z
  .strictObject({
    name: label(1, 64),
    value: label(0, 128),
    options: z.array(label(0, 128)).max(64),
  })
  .refine((s) => s.options.includes(s.value), 'value is one of options');

const ninjaTab = z.string().regex(/^[a-z0-9-]{1,32}$/u);
const ninjaLeagueSlug = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
// An item name is one line of item text; the longest PoE1 names are well under 128 characters.
const itemName = z
  .string()
  .min(1)
  .max(128)
  .refine(holdsNoControlCharacter, 'a name holds no control character');
const ninjaChoicesRaw = z.strictObject({
  minChaos: chaosAmount,
  maxChaos: chaosAmount.nullable(),
  unit: z.enum(NINJA_UNITS),
  avoid: z.enum(['tab', 'game']),
});

/** The most names one `ninja-filter` carries (`pts: src/content-ninja.ts:23`: past it the answer is a dozen pastes). */
export const NINJA_MAX_SELECTED = 200;

const extMessageRaw = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('hello'), page: z.enum(['trade', 'trade2', 'pobbin']) }),
  z.strictObject({
    kind: z.literal('search'),
    game: GameSchema,
    // pobb.in's own id rule is 5 to 90 characters; the bound leaves room, the page refuses past 90.
    buildId: z.string().regex(/^[A-Za-z0-9_-]{1,96}$/u),
    user: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/u)
      .optional(),
    target: searchTargetRaw,
    selects: z.array(pageSelectRaw).max(16),
  }),
  z.strictObject({
    kind: z.literal('ninja-prices'),
    tab: ninjaTab,
    leagueSlug: ninjaLeagueSlug,
  }),
  z.strictObject({
    kind: z.literal('ninja-filter'),
    tab: ninjaTab,
    leagueSlug: ninjaLeagueSlug,
    selected: z.array(itemName).max(NINJA_MAX_SELECTED),
    choices: ninjaChoicesRaw,
  }),
]);
export const ExtMessageSchema: z.ZodType<ExtMessage> = extMessageRaw satisfies SameType<
  ExtMessage,
  typeof extMessageRaw
>;

/**
 * The whole answer to a `hello`: the trade helper's one setting and, for the pobb.in page, the stored click binding
 * as its canonical string (S33 R1, R2; the page parses it) and whether a program is paired, whose bank a search then
 * waits for. R9: no token, no daemon origin.
 */
export type HelloAnswer = {
  readonly autoExpandFilters: boolean;
  readonly clickBind?: string | undefined;
  readonly paired?: boolean | undefined;
};

// The longest canonical binding, `ctrl+alt+shift+meta+mouse4`, is 26 characters.
const helloAnswerRaw = z.strictObject({
  autoExpandFilters: z.boolean(),
  clickBind: label(1, 32).optional(),
  paired: z.boolean().optional(),
});
export const HelloAnswerSchema: z.ZodType<HelloAnswer> = helloAnswerRaw satisfies SameType<
  HelloAnswer,
  typeof helloAnswerRaw
>;

/**
 * The worker's answer to a `search` (S33 R1, R7, R9): the trade tab opened (named item, its unmatched mod lines as
 * PoB wrote them, whether the bank counted it, null with no program paired, and what the user must know of its league), or the toast text of the failure that opened nothing.
 */
export type SearchAnswer =
  | {
      readonly kind: 'opened';
      readonly itemName: string;
      readonly unmatched: readonly string[];
      readonly counted: boolean | null;
      readonly leagueNote?: string | undefined;
    }
  | { readonly kind: 'failed'; readonly toast: string };

// Bounds (the spec names none): an item name and a mod line are one PoB line; an item has far fewer than 64 mod lines.
const searchAnswerRaw = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('opened'),
    itemName: label(1, 256),
    unmatched: z.array(label(1, 512)).max(64),
    counted: z.boolean().nullable(),
    leagueNote: label(1, 512).optional(),
  }),
  z.strictObject({ kind: z.literal('failed'), toast: label(1, 512) }),
]);
export const SearchAnswerSchema: z.ZodType<SearchAnswer> = searchAnswerRaw satisfies SameType<
  SearchAnswer,
  typeof searchAnswerRaw
>;

/** Why the worker has no poe.ninja answer: the daemon has no dense pass yet (404, 503), no pairing, no daemon, no PoE1 league set, a tab with no category rule, or another refusal. */
const NINJA_UNAVAILABLE = [
  'not-yet',
  'unpaired',
  'down',
  'no-league',
  'no-rule',
  'refused',
] as const;
type NinjaUnavailable = {
  readonly kind: 'unavailable';
  readonly reason: (typeof NINJA_UNAVAILABLE)[number];
};

/** One priced name of a tab at its dense chaos value (variants collapsed to the most valuable). */
type NinjaPricedItem = { readonly name: string; readonly chaos: number };

/** Chaos per unit from the dense Currency block; a unit the block lacks is absent. */
type NinjaRates = {
  readonly divine?: number;
  readonly exalted?: number;
  readonly mirror?: number;
};

/**
 * The worker's answer to `ninja-prices` (S33 R14): the tab's prices from the daemon's dense pass, the tab's names with
 * no price ("no daemon price for this tab"), the two leagues when the page's is not the daemon's, or why none.
 */
export type NinjaPricesAnswer =
  | {
      readonly kind: 'priced';
      readonly league: string;
      readonly items: readonly NinjaPricedItem[];
      readonly rates: NinjaRates;
      readonly choices: StoredNinjaChoices;
    }
  | {
      readonly kind: 'unpriced';
      readonly league: string;
      readonly names: readonly string[];
      readonly choices: StoredNinjaChoices;
    }
  | { readonly kind: 'league-mismatch'; readonly pageLeague: string; readonly daemonLeague: string }
  | NinjaUnavailable;

// A dense tab holds a few thousand names at most (base types); a league name is one short line.
const NINJA_MAX_ITEMS = 20_000;
const rate = z.number().positive().max(1e9);
const ninjaUnavailableRaw = z.strictObject({
  kind: z.literal('unavailable'),
  reason: z.enum(NINJA_UNAVAILABLE),
});
const ninjaPricesAnswerRaw = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('priced'),
    league: label(1, 64),
    items: z.array(z.strictObject({ name: itemName, chaos: chaosAmount })).max(NINJA_MAX_ITEMS),
    rates: z.strictObject({
      divine: rate.exactOptional(),
      exalted: rate.exactOptional(),
      mirror: rate.exactOptional(),
    }),
    choices: ninjaChoicesRaw,
  }),
  z.strictObject({
    kind: z.literal('unpriced'),
    league: label(1, 64),
    names: z.array(itemName).max(NINJA_MAX_ITEMS),
    choices: ninjaChoicesRaw,
  }),
  z.strictObject({
    kind: z.literal('league-mismatch'),
    pageLeague: ninjaLeagueSlug,
    daemonLeague: label(1, 64),
  }),
  ninjaUnavailableRaw,
]);
export const NinjaPricesAnswerSchema: z.ZodType<NinjaPricesAnswer> =
  ninjaPricesAnswerRaw satisfies SameType<NinjaPricesAnswer, typeof ninjaPricesAnswerRaw>;

/** One paste of the regex: its number, the pattern, the (lower-cased) names it lights, whether it is over the field. */
type NinjaFilterPart = {
  readonly part: number;
  readonly pattern: string;
  readonly names: readonly string[];
  readonly overBudget: boolean;
};

/** The worker's answer to `ninja-filter` (S33 R13): the numbered parts, the names no term separates, the inseparable pairs. */
export type NinjaFilterAnswer =
  | {
      readonly kind: 'built';
      readonly parts: readonly NinjaFilterPart[];
      readonly ambiguous: readonly string[];
      readonly inseparable: readonly {
        readonly selected: string;
        readonly unselected: string;
        readonly line: string;
      }[];
    }
  | NinjaUnavailable;

// One name alone may pass the field; a part never holds more than the selection.
const ninjaFilterAnswerRaw = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('built'),
    parts: z
      .array(
        z.strictObject({
          part: z.int().min(1).max(NINJA_MAX_SELECTED),
          pattern: label(1, 8192),
          names: z.array(itemName).max(NINJA_MAX_SELECTED),
          overBudget: z.boolean(),
        }),
      )
      .max(NINJA_MAX_SELECTED),
    ambiguous: z.array(itemName).max(NINJA_MAX_SELECTED),
    inseparable: z
      .array(z.strictObject({ selected: itemName, unselected: itemName, line: label(0, 1024) }))
      .max(NINJA_MAX_ITEMS),
  }),
  ninjaUnavailableRaw,
]);
export const NinjaFilterAnswerSchema: z.ZodType<NinjaFilterAnswer> =
  ninjaFilterAnswerRaw satisfies SameType<NinjaFilterAnswer, typeof ninjaFilterAnswerRaw>;
