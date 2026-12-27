// What only the printed rows of `upgrades` get: a handle for each, and the second column for those of the first list.
import type { Result } from '@exile-workbench/contracts';
import { endText } from './end-text.ts';
import { apartOf, buildLists, lookedSlots, mainRows } from './gains.ts';
import type { MarketCaller } from './port.ts';
import { partPrices, secondColumn, type ShownRow } from './second-column.ts';
import type { LookListing } from './slot-looks.ts';
import type { FoundListing, LookResult } from './types.ts';
import type {
  FoundRows,
  SecondColumn,
  ShownParts,
  UpgradeAsk,
  UpgradeParts,
  UpgradeRun,
} from './upgrade-types.ts';

const MINUTE_MS = 60_000;

type ShownDeps = {
  readonly parts: Pick<UpgradeParts, 'port' | 'measure' | 'listings' | 'clock' | 'recipeOf'>;
  readonly caller: MarketCaller;
  readonly ask: Pick<UpgradeAsk, 'build' | 'by'>;
  readonly signal: UpgradeRun['signal'];
};

type PrintedRow = LookListing & { readonly slot: string };

/** One listing can be found for two slots, so its id alone names no row. */
export const keyOf = ({ slot, listing }: Pick<PrintedRow, 'slot' | 'listing'>): string =>
  `${slot}, ${listing.id}`;

/** Every row the text prints, each once. */
const printedRows = (answer: FoundRows): readonly PrintedRow[] => {
  const looked = lookedSlots(answer.slots);
  const { top } = answer;
  const { notWearable, notModelled, notComparable } = apartOf(looked);
  const all: readonly PrintedRow[] = [
    ...mainRows(answer),
    ...(answer.scope === 'all' ? buildLists(looked, top).byDivine : []),
    ...[notWearable, notModelled, notComparable].flatMap((rows) => rows.slice(0, top)),
  ];
  return [...new Map(all.map((row) => [keyOf(row), row])).values()];
};

export const handleText = (handle: ShownParts['handle'] | null | undefined): string => {
  if (handle === null || handle === undefined) {
    return 'no handle yet';
  }
  return handle.ok ? `handle ${handle.value}` : `no handle, ${handle.error}`;
};

type SeenListing = {
  readonly game: FoundRows['build']['game'];
  readonly look: LookResult;
  readonly listing: FoundListing;
};

/** Stores the listing, so that the other commands know it by its handle. */
export const storeListing = async (
  { game, look, listing }: SeenListing,
  { listings, clock }: Pick<UpgradeParts, 'listings' | 'clock'>,
): Promise<Result<string, string>> =>
  listings.put({
    ...{ game, league: look.league, listingId: listing.id, item: listing.item },
    ...{ price: listing.price.asked, listedAt: listing.listedAt, queryId: look.queryId },
    seenAtMs: clock.nowMs() - look.ageMinutes * MINUTE_MS,
  });

const stored = async (
  { slot, look: id, listing }: PrintedRow,
  { slots, build }: FoundRows,
  parts: ShownDeps['parts'],
): Promise<Result<string, string>> => {
  const look = lookedSlots(slots)
    .filter((each) => each.slot === slot)
    .flatMap(({ looks }) => looks.looks)
    .find((each) => each.look === id);
  return look === undefined
    ? { ok: false, error: 'its search is gone' }
    : storeListing({ game: build.game, look, listing }, parts);
};

/** The second columns, or for every row the words of what kept them away. */
const secondsOf = async (
  answer: FoundRows,
  { parts, caller, ask: { build, by }, signal }: ShownDeps,
): Promise<ReadonlyMap<string, SecondColumn>> => {
  const worn = new Map(answer.slots.map((slot) => [slot.slot, slot.worn]));
  const shown = mainRows(answer).map((found): ShownRow => ({
    ...{ key: keyOf(found), row: found.row, worn: worn.get(found.slot) ?? null },
  }));
  let columns: ReadonlyMap<string, SecondColumn>;
  try {
    signal.throwIfAborted();
    columns = await secondColumn({
      shown,
      measure: async (candidates) =>
        parts.measure({ ...{ build, candidates, signal }, ...(by === undefined ? {} : { by }) }),
      prices: partPrices({
        ...{ desk: { port: parts.port, caller }, signal },
        recipeOf: async (item) => parts.recipeOf(build, item, signal),
      }),
    });
  } catch (error) {
    const why = endText(signal, error);
    if (why === null) {
      throw error;
    }
    columns = new Map(shown.map(({ key }) => [key, { kind: 'not-measured', why }]));
  }
  return columns;
};

/** Never rejects for the run's own end: what was found keeps its handles. */
export const shownParts = async (
  answer: FoundRows,
  deps: ShownDeps,
): Promise<readonly ShownParts[]> => {
  const seconds = await secondsOf(answer, deps);
  return Promise.all(
    printedRows(answer).map(async (found): Promise<ShownParts> => ({
      ...{ slot: found.slot, listingId: found.listing.id },
      handle: await stored(found, answer, deps.parts),
      second: seconds.get(keyOf(found)) ?? null,
    })),
  );
};
