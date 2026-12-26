// What the looks of a slot take and give (S42 R14 to R18).
import type { Result, Spend } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { ChangeRefusal } from '../engine/try-notes.ts';
import type { Row } from '../measure/row.ts';
import type { WornLine } from './plan/query.ts';
import type { MarketCaller } from './port.ts';
import type { Untried } from './repairs.ts';
import type {
  FoundListing,
  Loosened,
  LookId,
  LookResult,
  MustCount,
  SearchEnd,
  SlotPlan,
} from './types.ts';
import type { BestUniques, MeasureRows } from './uniques.ts';
import type { Asker } from './waits.ts';

/** A fetched listing as PoB reads it: the parts of the engine's answer to `read-listing` the looks need. */
export type ReadItem =
  | {
      readonly text: string;
      /** PoB lets it into the slot beside what is worn now. */
      readonly fits: boolean;
    }
  | {
      readonly refused: Omit<ChangeRefusal, 'code'> & { readonly code: Refusal['code'] };
    };

export type SlotSearchParts = {
  readonly plan: SlotPlan;
  /** The worn item's lines: the floor is summed again when fewer lines are sent. Empty for an empty slot. */
  readonly worn: readonly WornLine[];
  readonly caller: MarketCaller;
  readonly asker: Pick<Asker, 'search' | 'fetchMore' | 'spend'>;
  readonly read: (listing: FoundListing, signal: AbortSignal) => Promise<ReadItem>;
  readonly measure: MeasureRows;
  /** The two uniques to look up. They are measured at their turn, not before. */
  readonly uniques: (signal: AbortSignal) => Promise<Result<BestUniques, Refusal>>;
  /** A must line is on no item of the slot's kind but a unique. */
  readonly onlyUniques: boolean;
  /** How many rows the answer shows. A look goes on while its pages put a row among them (R15). */
  readonly top: number;
  readonly signal: AbortSignal;
  /** Told after each page and each step, so that a cut run has what was ready. */
  readonly report: (soFar: SlotLooks) => void;
};

/** A listing of the look that found it first. */
export type LookListing = { readonly look: LookId; readonly listing: FoundListing };

/** The row's name is the listing's id. A row with no numbers says why. */
export type MeasuredListing = LookListing & { readonly row: Row };

export type CutShort =
  | SearchEnd
  /** The run ended, with its own words. */
  | { readonly kind: 'cancelled'; readonly text: string }
  /** The engine gave no numbers for a page, so nothing more was searched. */
  | { readonly kind: 'not-measured'; readonly refusal: Refusal }
  | { readonly kind: 'no-sum' };

/** A look that was not sent, or not read to its end: `page` is the first one that is missing. */
export type LeftOut = { readonly look: LookId; readonly page: number; readonly why: CutShort };

/** What the looks gave so far. Plain data. */
export type SlotLooks = {
  /** In the order they were sent, the pages of each as one. */
  readonly looks: readonly LookResult[];
  readonly rows: readonly MeasuredListing[];
  /** No rate for its currency: not measured and told apart (R13). */
  readonly notComparable: readonly LookListing[];
  readonly aboveCap: number;
  /** Null until they were measured. */
  readonly uniques: BestUniques | null;
  readonly loosened: readonly Loosened[];
  /** Null when no must line is one a unique can have, or nothing was counted. */
  readonly mustCount: MustCount | null;
  /** What was never taken off, when too few were found in the end. */
  readonly untried: readonly Untried[];
  /** How many weighted lines the queries held, and whether the site refused more of them as too complex. */
  readonly lines: { readonly sent: number; readonly halved: boolean };
  /** Look 1 was sent again with a higher floor, because the site had sorted only a part. */
  readonly raisedFloor: boolean;
  readonly spend: Spend;
  readonly leftOut: readonly LeftOut[];
};

export type Pages = { readonly bestSum: number; readonly cheapest: number };

/** The searching of a slot by its halves. Each ends at a limit, a refusal or the run's end, and says so in `result`. */
export type SlotSearch = {
  /** Look 1 down to `pages`. A whole build takes 1 page of every slot first (R19). */
  readonly firstLook: (pages: number) => Promise<void>;
  /** The further pages of look 1, then look 2. */
  readonly deeper: (pages: Pages) => Promise<void>;
  /** The first repair. */
  readonly repair: (pages: number) => Promise<void>;
  /** PoB's own uniques, at no search. */
  readonly measureUniques: () => Promise<void>;
  /** The uniques that have the must lines, one search. Nothing before `measureUniques`, or when rares can have the lines and no unique of PoB's can. */
  readonly lookUpMustUniques: () => Promise<void>;
  /** PoB's own, then those with the must lines, or with no must line the two best on the market. */
  readonly lookUpUniques: () => Promise<void>;
  /** The second repair, a count. */
  readonly countWithoutCap: () => Promise<void>;
  readonly result: () => SlotLooks;
};
