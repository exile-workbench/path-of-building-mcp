// The measured listings of `upgrades` sorted into what they are for the build: what gains, what gains and breaks, what does not gain, and what has no rank with the reason.
import { holdsEverywhere, orderRows } from '../measure/order.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import type { LookListing, MeasuredListing } from './slot-looks.ts';
import type { FoundRows, FoundSlot } from './upgrade-types.ts';

/** A listing whose worth is a number, infinite included. */
type Gain = Omit<MeasuredListing, 'row'> & {
  readonly row: MeasuredRow;
  readonly score: number;
};

/** Each part in their order. */
export type SlotParts = {
  readonly clean: readonly Gain[];
  /** Gains, and loses a cap, an immunity or the means to pay a main skill, or does so in another state asked for. */
  readonly breaking: readonly Gain[];
  readonly noGain: readonly Gain[];
  readonly notWearable: readonly Gain[];
  readonly notModelled: readonly (Omit<MeasuredListing, 'row'> & { readonly row: MeasuredRow })[];
  readonly notComparable: readonly LookListing[];
  /** PoB took no such item, or the run ended first. */
  readonly noNumbers: readonly MeasuredListing[];
};

const scoreOf = ({ score }: Pick<Row, 'score'>): number | null => {
  if (typeof score !== 'string') {
    return score;
  }
  return score === 'infinite' ? Infinity : -Infinity;
};

const bySize = <Found extends Pick<Gain, 'score'>>(gains: readonly Found[]): readonly Found[] =>
  gains.toSorted((a, b) => (a.score === b.score ? 0 : b.score - a.score));

export const partsOf = ({ looks }: Pick<FoundSlot, 'looks'>): SlotParts => {
  const foundAs = new Map(looks.rows.map((found) => [found.row, found]));
  const ordered = orderRows(looks.rows.map(({ row }) => row)).flatMap(({ row }) => {
    const found = foundAs.get(row);
    return found === undefined ? [] : [found];
  });
  const ranked = ordered.flatMap((found): readonly Gain[] => {
    const { row } = found;
    const score = scoreOf(row);
    return row.status === 'measured' && score !== null ? [{ ...found, row, score }] : [];
  });
  const wearable = ranked.filter(({ row }) => row.wearable?.ok !== false);
  const gaining = wearable.filter(({ score }) => score > 0);
  return {
    clean: gaining.filter(({ row }) => holdsEverywhere(row)),
    // One that breaks in a state and one with no numbers in it stand in one list, by the score.
    breaking: bySize(gaining.filter(({ row }) => !holdsEverywhere(row))),
    noGain: wearable.filter(({ score }) => score <= 0),
    notWearable: ranked.filter(({ row }) => row.wearable?.ok === false),
    // A measured row with no score has a stat of `by` that cannot be compared: it has no rank either.
    notModelled: ordered.flatMap((found) => {
      const { row } = found;
      return row.reason === null && row.score === null ? [{ ...found, row }] : [];
    }),
    notComparable: looks.notComparable,
    noNumbers: ordered.filter(({ row }) => row.reason !== null),
  };
};

type Looked<Slot> = Extract<Slot, { readonly kind: 'looked' }>;

export const lookedSlots = <Slot extends { readonly kind: string }>(
  slots: readonly Slot[],
): readonly Looked<Slot>[] => slots.filter((slot): slot is Looked<Slot> => slot.kind === 'looked');

/** The rows an answer shows of a slot: the best `top` by the first column, whether they gain or not. */
const shownOf = (slot: Pick<FoundSlot, 'looks'>, top: number): readonly Gain[] => {
  const { clean, breaking, noGain } = partsOf(slot);
  return [...clean, ...breaking, ...noGain].slice(0, top);
};

export type SlotGain = Gain & { readonly slot: string };

/** Under it a gain is left out of the list by price: a cheap nothing would lead it. */
const SMALL_GAIN = 0.01;

type BuildLists = {
  readonly byGain: readonly SlotGain[];
  readonly byDivine: readonly (SlotGain & { readonly perDivine: number })[];
  /** Gains under 1 % that the second list leaves out. */
  readonly small: number;
};

const byPrice = (gains: readonly SlotGain[]): BuildLists['byDivine'] =>
  gains
    .flatMap((gain) => {
      const { price } = gain.listing;
      return price.kind === 'comparable' && gain.score >= SMALL_GAIN
        ? [{ ...gain, perDivine: gain.score / price.divine }]
        : [];
    })
    .toSorted((a, b) => (a.perDivine === b.perDivine ? 0 : b.perDivine - a.perDivine));

const printedParts = (
  slots: readonly FoundSlot[],
): readonly { readonly slot: string; readonly parts: SlotParts }[] =>
  slots.map((each) => ({ slot: each.slot, parts: partsOf(each) }));

type Apart<Found> = readonly (Found & { readonly slot: string })[];

/** What stands apart and has no rank, over all the slots. */
export type ApartRows = {
  readonly notWearable: Apart<Gain>;
  readonly notModelled: Apart<SlotParts['notModelled'][number]>;
  readonly notComparable: Apart<LookListing>;
};

export const apartOf = (slots: readonly FoundSlot[]): ApartRows => {
  const all = printedParts(slots);
  return {
    notWearable: bySize(
      all.flatMap(({ slot, parts }) => parts.notWearable.map((row) => ({ ...row, slot }))),
    ),
    notModelled: all.flatMap(({ slot, parts }) =>
      parts.notModelled.map((row) => ({ ...row, slot })),
    ),
    notComparable: all.flatMap(({ slot, parts }) =>
      parts.notComparable.map((row) => ({ ...row, slot })),
    ),
  };
};

/** The two lists of a whole build, over all its slots. What breaks something stands behind what does not. */
export const buildLists = (slots: readonly FoundSlot[], top: number): BuildLists => {
  const all = printedParts(slots);
  const of = (part: 'clean' | 'breaking'): readonly SlotGain[] =>
    all.flatMap(({ slot, parts }) => parts[part].map((gain) => ({ ...gain, slot })));
  const [clean, breaking] = [of('clean'), of('breaking')];
  return {
    byGain: [...bySize(clean), ...bySize(breaking)].slice(0, top),
    byDivine: [...byPrice(clean), ...byPrice(breaking)].slice(0, top),
    small: [...clean, ...breaking].filter(({ score }) => score < SMALL_GAIN).length,
  };
};

/** The rows of the first list: those that gain, then the nearest to it, until `top`. */
export const mainRows = ({
  scope,
  slots,
  top,
}: Pick<FoundRows, 'scope' | 'slots' | 'top'>): readonly SlotGain[] => {
  const looked = lookedSlots(slots);
  if (scope === 'slot') {
    return looked.flatMap((each) =>
      shownOf(each, top).map((gain) => ({ ...gain, slot: each.slot })),
    );
  }
  const others = looked.flatMap((each) =>
    partsOf(each).noGain.map((gain) => ({ ...gain, slot: each.slot })),
  );
  return [...buildLists(looked, top).byGain, ...bySize(others)].slice(0, top);
};
