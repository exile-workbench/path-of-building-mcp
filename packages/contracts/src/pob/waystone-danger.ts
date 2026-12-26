// What a PoE2 waystone takes from the player's build: POST /pob/waystone (S40 R29), a copied one in, each of its modifiers out, and GET /pob/waystone/dangers (S40 R30), every modifier one can have.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { boundedItemText } from '../price/request.ts';

/** PoE2 alone has this class: a PoE1 map says `Maps`. */
const WAYSTONE = /^Item Class: Waystones\r?$/mu;

export const isWaystone = (itemText: string): boolean => WAYSTONE.test(itemText);

type WaystoneRequest = { readonly itemText: string };

const waystoneRequestRaw = z.strictObject({
  itemText: boundedItemText.refine(isWaystone, { error: 'itemText is no PoE2 waystone' }),
});
export const WaystoneRequestSchema: z.ZodType<WaystoneRequest> =
  waystoneRequestRaw satisfies SameType<WaystoneRequest, typeof waystoneRequestRaw>;

/** Absent = the figures are the whole loss. A curse is measured at its lowest level, so it costs that much or more. */
type AtLeast = { readonly atLeast?: true };

/** `line` is the item's own text, roll included. A lost share is in percent, a gain below zero. */
export type WaystoneModifier =
  | ({
      readonly kind: 'measured';
      readonly line: string;
      readonly hitsLostPct: number;
      readonly damageLostPct: number;
      readonly recoveryLostPct: number;
    } & AtLeast)
  /** Path of Building reads it and nothing of this build moves. */
  | { readonly kind: 'no-effect'; readonly line: string }
  /** Dangerous, and no number exists: never shown as safe. */
  | { readonly kind: 'not-measured'; readonly line: string }
  /** No danger: rarity, pack size, extra content. */
  | { readonly kind: 'loot'; readonly line: string };

/** The map as one state of the build, never the sum of its lines. */
export type WaystoneWhole = AtLeast & {
  readonly hitsLostPct: number;
  readonly damageLostPct: number;
  /** How many modifiers it leaves out for want of a number. */
  readonly unmeasured: number;
};

/** The player's build a waystone is measured on. */
type MeasuredBuild = {
  readonly name: string;
  readonly level: number;
  /** ISO, of the character's import. */
  readonly importedAt: string;
  /**
   * S40 R31. `running` = this character is being imported or measured anew: another ask later is answered on that.
   * `another` = so is another character, the one he plays. The rest say why this build is old and stays so until he helps in
   * PoB2: by a login to GGG, by a login that can be read, by Import pressed once. `older-pob` = an older Path of Building
   * imported it, and no fresh import came yet. Absent = none of it.
   */
  readonly refresh?:
    'running' | 'another' | 'login-ended' | 'login-unread' | 'press-import' | 'older-pob';
  /** In percent, below zero. GGG does not say the act a character is in, so the import estimates it. Absent = he set it himself. */
  readonly penaltyEstimate?: number;
};

export type WaystoneDanger =
  | {
      readonly status: 'ok';
      readonly build: MeasuredBuild;
      readonly modifiers: readonly WaystoneModifier[];
      readonly whole: WaystoneWhole;
    }
  /** No PoE2 character of the player is imported. */
  | { readonly status: 'no-build' }
  | { readonly status: 'unidentified' }
  /** `reason` is a sentence for the player. */
  | { readonly status: 'failed'; readonly reason: string };

type WorstModifier = AtLeast & {
  /** At its highest roll. One over two lines keeps its line break. */
  readonly line: string;
  /** The words the game's stash search finds this modifier by, whatever its roll. */
  readonly search: string;
  /** In percent of the hits survived, a gain below zero. */
  readonly hitsLostPct: number;
};

/** GET /pob/waystone/dangers (S40 R30): what each modifier a waystone can have costs the build, measured in the background. */
export type WaystoneDangers =
  | {
      readonly status: 'ok';
      readonly build: MeasuredBuild;
      readonly modifiers: readonly WorstModifier[];
      /** The dangers of a waystone that have no figure: never shown as safe. */
      readonly unmeasured: number;
    }
  /** `done` of `all` have been measured. Another ask later tells more. */
  | { readonly status: 'measuring'; readonly done: number; readonly all: number }
  /** No PoE2 character of the player is imported. */
  | { readonly status: 'no-build' }
  /** The measurement broke off, and the next ask goes on with it; or Path of Building is off. */
  | { readonly status: 'failed' };

const line = z.string().min(1);
const lost = z.number();
const atLeast = z.literal(true).exactOptional();

const measuredBuild = z.strictObject({
  name: z.string().min(1),
  level: z.int().min(1).max(100),
  importedAt: z.iso.datetime(),
  refresh: z
    .enum(['running', 'another', 'login-ended', 'login-unread', 'press-import', 'older-pob'])
    .exactOptional(),
  penaltyEstimate: z.int().min(-60).max(0).exactOptional(),
});

const waystoneDangerRaw = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('ok'),
    build: measuredBuild,
    modifiers: z.array(
      z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('measured'),
          line,
          hitsLostPct: lost,
          damageLostPct: lost,
          recoveryLostPct: lost,
          atLeast,
        }),
        z.strictObject({ kind: z.literal('no-effect'), line }),
        z.strictObject({ kind: z.literal('not-measured'), line }),
        z.strictObject({ kind: z.literal('loot'), line }),
      ]),
    ),
    whole: z.strictObject({
      hitsLostPct: lost,
      damageLostPct: lost,
      unmeasured: z.int().min(0),
      atLeast,
    }),
  }),
  z.strictObject({ status: z.literal('no-build') }),
  z.strictObject({ status: z.literal('unidentified') }),
  z.strictObject({ status: z.literal('failed'), reason: z.string().min(1) }),
]);
export const WaystoneDangerSchema: z.ZodType<WaystoneDanger> = waystoneDangerRaw satisfies SameType<
  WaystoneDanger,
  typeof waystoneDangerRaw
>;

const count = z.int().min(0);

const waystoneDangersRaw = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('ok'),
    build: measuredBuild,
    modifiers: z.array(
      z.strictObject({
        line: z.string().min(1),
        search: z.string().min(1),
        hitsLostPct: z.number(),
        atLeast,
      }),
    ),
    unmeasured: count,
  }),
  z.strictObject({ status: z.literal('measuring'), done: count, all: count }),
  z.strictObject({ status: z.literal('no-build') }),
  z.strictObject({ status: z.literal('failed') }),
]);
export const WaystoneDangersSchema: z.ZodType<WaystoneDangers> =
  waystoneDangersRaw satisfies SameType<WaystoneDangers, typeof waystoneDangersRaw>;
