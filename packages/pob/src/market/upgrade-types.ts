// What a run of `upgrades` takes and gives: its parts as functions, its ask, and its result as plain facts with no words.
import type { Divine, Result, Spend } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { EquippedItem, ListRow, Measurement } from '../engine/protocol.ts';
import type { ItemPart } from '../engine/try-notes.ts';
import type { Guide } from '../measure/guide.ts';
import type { Measure } from '../measure/measure.ts';
import type { AskedState, StateMeasured } from '../measure/place.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import type { By, RulerWords } from '../measure/score.ts';
import type { ListingStore } from './listings/store.ts';
import type { SiteStats } from './plan/query.ts';
import type { WeightsAsk } from './plan/weights.ts';
import type { MarketPort, MarketRefusal, RatesAnswer } from './port.ts';
import type { ReadItem, SlotLooks } from './slot-looks.ts';
import type { Cap, FoundListing, ItemPrice, SlotPlan, UnweighedLine, Weights } from './types.ts';
import type { MarketWait } from './waits.ts';

/** The build the upgrades are for. */
export type UpgradeBuild = Pick<PobBuild, 'id' | 'game' | 'xml'>;

type MeasureAsk = Omit<Parameters<Measure>[0], 'options'>;

/** `measure` with the config options of the build's game filled in. */
export type MeasureBuild = (ask: MeasureAsk) => ReturnType<Measure>;

export type UpgradeParts = {
  readonly port: Pick<MarketPort, 'search' | 'price' | 'rates' | 'itemFilters' | 'ninja' | 'names'>;
  readonly clock: {
    readonly monoMs: () => number;
    readonly setTimer: (ms: number, fn: () => void) => () => void;
    /** The wall clock. */
    readonly nowMs: () => number;
  };
  readonly measure: MeasureBuild;
  readonly weightsOf: (ask: WeightsAsk) => Promise<Result<Weights, Refusal>>;
  readonly siteStats: (game: UpgradeBuild['game']) => SiteStats;
  readonly read: (
    build: UpgradeBuild,
    place: { readonly slot: string; readonly listing: FoundListing },
    signal: AbortSignal,
  ) => Promise<ReadItem>;
  /** PoB's list `uniques` of a slot. */
  readonly uniqueList: (
    build: UpgradeBuild,
    slot: string,
    signal: AbortSignal,
  ) => Promise<Result<readonly ListRow[], Refusal>>;
  /** PoB's words for the goods of the worn item's anoint. Null when the active tree names none. */
  readonly recipeOf: (
    build: UpgradeBuild,
    worn: EquippedItem,
    signal: AbortSignal,
  ) => Promise<Result<readonly string[] | null, Refusal>>;
  readonly listings: Pick<ListingStore, 'put'>;
  readonly guide: Pick<Guide, 'planOf'>;
};

export type UpgradeAsk = {
  readonly build: UpgradeBuild;
  readonly by?: By;
  /** Null when no budget was given. */
  readonly cap: Divine | null;
  readonly must: readonly string[];
  readonly later: boolean;
  readonly top: number;
  /** Other states of the build every found listing is measured in too. */
  readonly alsoIn?: readonly AskedState[];
  readonly skipGuide?: string;
};

/** What a held run gives its work. */
export type UpgradeRun = {
  readonly signal: AbortSignal;
  /** All that is ready so far, in place of what was told before. */
  readonly report: (soFar: Upgrades) => void;
  /** What the run stands at, in words. */
  readonly step: (text: string) => void;
  /** A wait for the bank that starts, null when it is over. */
  readonly wait: (wait: MarketWait | null) => void;
};

/** What the plan of a slot could not take in. Each is said in the answer. */
export type PlanNotes = {
  /** The base the lines were weighed on. */
  readonly base: string;
  readonly unweighed: readonly UnweighedLine[];
  /** Lines that raise the score and that the trade site does not list. */
  readonly notListed: readonly UnweighedLine[];
  /** The must lines PoB does not list for this kind of item: only a unique can have them. */
  readonly mustNotOfKind: readonly string[];
  /** Why the worn item's own sum is no floor here. Null when it is, or the slot is empty. */
  readonly noFloor: string | null;
  /** Why the daemon's item names were not read, so the base and the unique were asked as PoB writes them. Null when they were. */
  readonly namesNotRead: string | null;
};

export type SlotOutcome = { readonly slot: string; readonly worn: EquippedItem | null } & (
  | {
      readonly kind: 'looked';
      readonly plan: SlotPlan;
      readonly notes: PlanNotes;
      readonly looks: SlotLooks;
    }
  /** The run ended while its lines were weighed: there is no query from half a list. */
  | { readonly kind: 'not-weighed'; readonly weighed: number }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  /** Left out by the rules of a whole build, or the run ended before it. */
  | { readonly kind: 'skipped'; readonly why: string }
);

export type LookedSlot = Extract<SlotOutcome, { readonly kind: 'looked' }>;

/** A slot with what was found for it, by a plan or by a query of the caller's own. */
export type FoundSlot = Omit<LookedSlot, 'plan' | 'notes'>;

/** What the rows of an answer are read from. */
export type FoundRows = Pick<Upgrades, 'scope' | 'build' | 'top' | 'shown'> & {
  readonly slots: readonly (FoundSlot | Exclude<SlotOutcome, LookedSlot>)[];
};

/** The slot is his, some of the slots are, or he deals more than the character's main skill. */
export type SquireReason = 'his-slot' | 'his-and-own' | 'his-damage';

export type PartPrice = { readonly what: string; readonly price: ItemPrice };

/** A shown row with the worn runes and anoint on it. */
export type SecondColumn =
  | {
      readonly kind: 'measured';
      readonly row: MeasuredRow;
      /** What went over from the worn item: the line of an anoint, the name of a rune and how many of the worn ones. */
      readonly moved: readonly ItemPart[];
      /** What the worn item has and the listing has no place for. */
      readonly stayed: readonly ItemPart[];
      readonly prices: readonly PartPrice[];
    }
  /** The worn item has none, or the listing has no place for them: the first column is the whole of it. */
  | { readonly kind: 'nothing-moves' }
  | { readonly kind: 'not-measured'; readonly why: string };

/** What only a printed row gets. */
export type ShownParts = {
  readonly slot: string;
  readonly listingId: string;
  /** The handle, or why there is none. */
  readonly handle: Result<string, string>;
  /** Null for a row that stands apart or in the second list alone. */
  readonly second: SecondColumn | null;
};

export type Upgrades = {
  readonly scope: 'slot' | 'all';
  readonly build: Pick<UpgradeBuild, 'id' | 'game'>;
  readonly top: number;
  readonly cap: Cap | null;
  readonly must: readonly string[];
  readonly rates: RatesAnswer | null;
  /** Why there are no rates. */
  readonly ratesRefused: MarketRefusal | null;
  /** The build as it is: the base every row is told against. */
  readonly base: Measurement;
  readonly control: MeasuredRow;
  readonly ruler: RulerWords;
  /** The other states every listing was measured in. */
  readonly states: readonly StateMeasured[];
  /** Why the Squire's numbers are the score though the caller named none. */
  readonly bySquire: SquireReason | null;
  readonly guide: { readonly first: readonly string[]; readonly rows: readonly Row[] };
  readonly slots: readonly SlotOutcome[];
  readonly shown: readonly ShownParts[];
  readonly spend: Spend;
  /** What cut the run short, in words. Null when it came to its own end. */
  readonly ended: string | null;
  /** Whether more is to come. */
  readonly done: boolean;
};
