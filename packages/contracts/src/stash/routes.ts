// The /stash routes' contracts (S29 R11, R15): the four answers, the PUT body and the stash.snapshot event.
import { z } from 'zod';
import { LeagueIdSchema, type LeagueId } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';

export type StashTabsAnswer = {
  readonly league: LeagueId;
  /** By tab index. */
  readonly tabs: readonly {
    readonly id: string;
    readonly name: string;
    readonly type: string;
    readonly tabIndex: number;
    readonly colour: string | null;
    readonly tracked: boolean;
    readonly firstSeenAtMs: number;
    readonly lastSeenAtMs: number;
  }[];
  /** TS-MOD-25: present only when the limit cut tabs off; a PUT's written tab is in the list even then. */
  readonly truncated?: true;
};

export type StashTrackBody = { readonly tracked: boolean };

/** Both counts or neither, as one optional member of counts (as /status does); `priced` never over `total`. */
type StashItemCounts = { readonly priced: number; readonly total: number };

export type StashSnapshotsAnswer = {
  readonly league: LeagueId;
  /** Newest first. An open snapshot's close members are null. */
  readonly snapshots: readonly {
    readonly id: number;
    readonly takenAtMs: number;
    readonly closedAtMs: number | null;
    readonly complete: boolean | null;
    /** Over the priced items only. */
    readonly totalChaos: number | null;
    readonly divineChaos: number | null;
    /** The download of the poe.ninja pass the items are priced by, null with none. */
    readonly passAtMs: number | null;
    readonly tabsWalked: number | null;
    readonly error: string | null;
    /**
     * TS-MOD-27: of a complete walk closed since the counts were kept, absent otherwise. `priced` of the `total` items the
     * walk read: none priced of some is no value, none of none an empty stash.
     */
    readonly itemCounts?: StashItemCounts;
  }[];
  /** The `before` of the next page, null on the last page. */
  readonly next: number | null;
};

export type StashSnapshotItemsAnswer = {
  readonly id: number;
  readonly items: readonly {
    readonly tabId: string;
    readonly itemId: string;
    readonly typeLine: string;
    readonly baseType: string;
    readonly name: string;
    readonly frameType: number;
    readonly stackSize: number | null;
    readonly ilvl: number | null;
    /** Null exactly when no pass line matched: unpriced, never zero. */
    readonly unitChaos: number | null;
    /** `approx`: the cheapest of several lines nothing tells apart. */
    readonly matchKind: 'exact' | 'approx' | 'none';
  }[];
  /** The `after` of the next page (`<tabId>/<itemId>`), null on the last page. */
  readonly next: string | null;
  /** The snapshot's items are no longer kept (S29 R16): `items` is empty. Absent while they are. */
  readonly itemsPruned?: true;
};

export type StashSnapshotEvent = {
  readonly league: LeagueId;
  readonly id: number;
  readonly complete: boolean;
};

const ms = z.int().min(0);
const id = z.int().min(1);

const stashTabsAnswerRaw = z.strictObject({
  league: LeagueIdSchema,
  tabs: z.array(
    z.strictObject({
      id: z.string().min(1),
      name: z.string(),
      type: z.string(),
      tabIndex: z.int().min(0),
      colour: z.string().nullable(),
      tracked: z.boolean(),
      firstSeenAtMs: ms,
      lastSeenAtMs: ms,
    }),
  ),
  truncated: z.literal(true).exactOptional(),
});
export const StashTabsAnswerSchema: z.ZodType<StashTabsAnswer> =
  stashTabsAnswerRaw satisfies SameType<StashTabsAnswer, typeof stashTabsAnswerRaw>;

const stashTrackBodyRaw = z.strictObject({ tracked: z.boolean() });
export const StashTrackBodySchema: z.ZodType<StashTrackBody> = stashTrackBodyRaw satisfies SameType<
  StashTrackBody,
  typeof stashTrackBodyRaw
>;

const stashSnapshotsAnswerRaw = z.strictObject({
  league: LeagueIdSchema,
  snapshots: z.array(
    z.strictObject({
      id,
      takenAtMs: ms,
      closedAtMs: ms.nullable(),
      complete: z.boolean().nullable(),
      totalChaos: z.number().nullable(),
      divineChaos: z.number().nullable(),
      passAtMs: ms.nullable(),
      tabsWalked: z.int().min(0).nullable(),
      error: z.string().nullable(),
      itemCounts: z
        .strictObject({ priced: z.int().min(0), total: z.int().min(0) })
        .refine((c) => c.priced <= c.total, 'priced is at most total')
        .exactOptional(),
    }),
  ),
  next: id.nullable(),
});
export const StashSnapshotsAnswerSchema: z.ZodType<StashSnapshotsAnswer> =
  stashSnapshotsAnswerRaw satisfies SameType<StashSnapshotsAnswer, typeof stashSnapshotsAnswerRaw>;

const stashSnapshotItemsAnswerRaw = z.strictObject({
  id,
  items: z.array(
    z.strictObject({
      tabId: z.string().min(1),
      itemId: z.string().min(1),
      typeLine: z.string(),
      baseType: z.string(),
      name: z.string(),
      frameType: z.int(),
      stackSize: z.int().nullable(),
      ilvl: z.int().nullable(),
      unitChaos: z.number().nullable(),
      matchKind: z.enum(['exact', 'approx', 'none']),
    }),
  ),
  next: z.string().nullable(),
  itemsPruned: z.literal(true).exactOptional(),
});
export const StashSnapshotItemsAnswerSchema: z.ZodType<StashSnapshotItemsAnswer> =
  stashSnapshotItemsAnswerRaw satisfies SameType<
    StashSnapshotItemsAnswer,
    typeof stashSnapshotItemsAnswerRaw
  >;

const stashSnapshotEventRaw = z.strictObject({
  league: LeagueIdSchema,
  id,
  complete: z.boolean(),
});
export const StashSnapshotEventSchema: z.ZodType<StashSnapshotEvent> =
  stashSnapshotEventRaw satisfies SameType<StashSnapshotEvent, typeof stashSnapshotEventRaw>;
