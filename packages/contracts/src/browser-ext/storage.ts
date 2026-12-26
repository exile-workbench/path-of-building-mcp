// S32 data, R7, R8, S33 R10: the extension's stored shapes, read back from chrome.storage through these schemas: the pairing (`ew.pairing`), the pending pairing (`ew.pairing.pending`), the last leagues read from /status (`ew.leagues`), an unpaired extension's league picks and the trade site's lists (`ew.leaguePicks`, `ew.leagueLists`) and the user's settings (`ew.settings`, one table of 14 rows and the schema derived from it).
import { z } from 'zod';
import { DaemonOriginSchema, DaemonTokenSchema } from '../common/daemon.ts';
import { LeagueIdSchema } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';

/** The daemon the extension is paired with: always `http://127.0.0.1:<port>`, a 64-hex token. */
export type StoredPairing = { readonly origin: string; readonly token: string };

/** A pairing the Hub proposed, waiting for the user's Confirm in the popup until `expiresAt` (wall-clock ms). */
export type StoredPendingPairing = StoredPairing & { readonly expiresAt: number };

/** One league name per game, `''` when not set: the last ones read from /status (X114), or an unpaired user's picks. */
export type StoredLeagues = { readonly poe1: string; readonly poe2: string };

/** The trade site's league names in its own order, empty for a game whose list was never read, and when both were last asked (wall-clock ms). */
export type StoredLeagueLists = {
  readonly askedAtMs: number;
  readonly poe1: readonly string[];
  readonly poe2: readonly string[];
};

const origin = DaemonOriginSchema;
const token = DaemonTokenSchema;

const storedPairingRaw = z.strictObject({ origin, token });
export const StoredPairingSchema: z.ZodType<StoredPairing> = storedPairingRaw satisfies SameType<
  StoredPairing,
  typeof storedPairingRaw
>;

const storedPendingPairingRaw = z.strictObject({ origin, token, expiresAt: z.int() });
export const StoredPendingPairingSchema: z.ZodType<StoredPendingPairing> =
  storedPendingPairingRaw satisfies SameType<StoredPendingPairing, typeof storedPendingPairingRaw>;

const storedLeaguesRaw = z.strictObject({ poe1: z.string(), poe2: z.string() });
export const StoredLeaguesSchema: z.ZodType<StoredLeagues> = storedLeaguesRaw satisfies SameType<
  StoredLeagues,
  typeof storedLeaguesRaw
>;

const leagueNames = z.array(
  z.string().refine((name) => LeagueIdSchema.safeParse(name).success, 'not a league name'),
);
const storedLeagueListsRaw = z.strictObject({
  askedAtMs: z.int(),
  poe1: leagueNames,
  poe2: leagueNames,
});
export const StoredLeagueListsSchema: z.ZodType<StoredLeagueLists> =
  storedLeagueListsRaw satisfies SameType<StoredLeagueLists, typeof storedLeagueListsRaw>;

/**
 * The 14 settings of `ew.settings` in the popup's order (S33 R10, `pts: src/lib/settings.ts:8-105`): kind, default and
 * the select options; the user-facing labels live with the popup (`apps/browser-ext/src/lib/settings/settings.ts`).
 * `clickBind` holds a canonical binding string whose grammar and conflicts are the extension's `bind.ts`.
 */
export const STORED_SETTINGS = {
  // Middle click, what the old extension shipped with: an install that never opens the popup keeps it.
  clickBind: { kind: 'bind', default: 'mouse1' },
  listingMode: {
    kind: 'select',
    default: 'securable',
    options: ['securable', 'available', 'online', 'any'],
  },
  listedRecency: { kind: 'select', default: 'any', options: ['any', '1day', '3days', '1week'] },
  searchMode: { kind: 'select', default: 'and', options: ['and', 'count75', 'count50'] },
  useItemValues: { kind: 'toggle', default: true },
  matchCorrupted: { kind: 'toggle', default: true },
  matchInfluence: { kind: 'toggle', default: true },
  // Fracture is a crafting property: demanding it cuts a typical search from hundreds of listings to one.
  matchFractured: { kind: 'toggle', default: false },
  rarityNonUnique: { kind: 'toggle', default: true },
  magicBaseType: { kind: 'select', default: 'flasks', options: ['flasks', 'all', 'off'] },
  minLinks: { kind: 'toggle', default: true },
  minItemLevel: { kind: 'toggle', default: false },
  minQuality: { kind: 'toggle', default: false },
  // S32's trade-page helper switch (S32 R16), same meaning: on unless stored as false.
  autoExpandFilters: { kind: 'toggle', default: true },
} as const;

type SettingRows = typeof STORED_SETTINGS;
type SettingValue<R> = R extends { readonly kind: 'toggle' }
  ? boolean
  : R extends { readonly options: readonly (infer V)[] }
    ? V
    : string;

/** `ew.settings` resolved: every one of the 14 keys with a valid value. */
export type StoredSettings = { readonly [K in keyof SettingRows]: SettingValue<SettingRows[K]> };

// Each member falls back to its own row's default alone: one bad value never resets the others.
const toggleMember = (row: { readonly default: boolean }) => z.boolean().catch(row.default);
const selectMember = <V extends string>(row: {
  readonly default: NoInfer<V>;
  readonly options: readonly V[];
}) => z.literal(row.options).catch(row.default);
const bindMember = (row: { readonly default: string }) => z.string().catch(row.default);

// Plain z.object, not strict: S33 R10 reads an unknown key (one an older build wrote) as dropped, never as a refusal.
const storedSettingsRaw = z.object({
  clickBind: bindMember(STORED_SETTINGS.clickBind),
  listingMode: selectMember(STORED_SETTINGS.listingMode),
  listedRecency: selectMember(STORED_SETTINGS.listedRecency),
  searchMode: selectMember(STORED_SETTINGS.searchMode),
  useItemValues: toggleMember(STORED_SETTINGS.useItemValues),
  matchCorrupted: toggleMember(STORED_SETTINGS.matchCorrupted),
  matchInfluence: toggleMember(STORED_SETTINGS.matchInfluence),
  matchFractured: toggleMember(STORED_SETTINGS.matchFractured),
  rarityNonUnique: toggleMember(STORED_SETTINGS.rarityNonUnique),
  magicBaseType: selectMember(STORED_SETTINGS.magicBaseType),
  minLinks: toggleMember(STORED_SETTINGS.minLinks),
  minItemLevel: toggleMember(STORED_SETTINGS.minItemLevel),
  minQuality: toggleMember(STORED_SETTINGS.minQuality),
  autoExpandFilters: toggleMember(STORED_SETTINGS.autoExpandFilters),
});
/** Parses any object: a missing or malformed member reads as its default, an unknown key is dropped; a non-object refuses. */
export const StoredSettingsSchema: z.ZodType<StoredSettings> = storedSettingsRaw satisfies SameType<
  StoredSettings,
  typeof storedSettingsRaw
>;

/** The poe.ninja modal's price units: chaos and the three dense rates (S33 R13). */
export const NINJA_UNITS = ['chaos', 'divine', 'exalted', 'mirror'] as const;
export type NinjaUnit = (typeof NINJA_UNITS)[number];

/**
 * `ew.ninjaFilter`, the poe.ninja modal's remembered choices (S33 R13, `pts: src/lib/ninja.ts:13-36`): the price range
 * in chaos (`maxChaos` null = no ceiling), the unit it is shown in and the avoid scope.
 */
export type StoredNinjaChoices = {
  readonly minChaos: number;
  readonly maxChaos: number | null;
  readonly unit: NinjaUnit;
  readonly avoid: 'tab' | 'game';
};

/** A chaos price: a mirror is under 1e6 chaos; the bound refuses a corrupted value, not a real one. */
export const chaosAmount: z.ZodNumber = z.number().min(0).max(1e9);
// Plain z.object with per-member defaults, as `ew.settings`: storage is shared with older builds.
const storedNinjaChoicesRaw = z.object({
  minChaos: chaosAmount.catch(10),
  maxChaos: chaosAmount.nullable().catch(null),
  unit: z.enum(NINJA_UNITS).catch('chaos'),
  avoid: z.enum(['tab', 'game']).catch('tab'),
});
/** Parses any object: a missing or malformed member reads as its default; a non-object refuses. */
export const StoredNinjaChoicesSchema: z.ZodType<StoredNinjaChoices> =
  storedNinjaChoicesRaw satisfies SameType<StoredNinjaChoices, typeof storedNinjaChoicesRaw>;
