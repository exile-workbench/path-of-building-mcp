// The answer of `search` as text and as data: the best row first, how it was searched with the link of the query, then every measured listing in its part. It advises no purchase.
import { numberText } from '../answers/value.ts';
import { after } from '../commands/words.ts';
import { changeText, holdsEverywhere, rulerText, rowText } from '../measure/order.ts';
import type { MeasuredRow } from '../measure/row.ts';
import { apartOf, mainRows, partsOf, type SlotGain } from './gains.ts';
import {
  bySquireLines,
  countsOf,
  countedOutText,
  countText,
  leftText,
  listed,
  ratesText,
  type TextParts,
} from './head.ts';
import { notHeldTitle, stateNotes } from './in-states.ts';
import { lookLinkText } from './link.ts';
import { floorsBroken } from './outfit/rules.ts';
import { askedWords } from './own-groups.ts';
import type { OwnSearch } from './own-search.ts';
import { outputsAfter } from './plan/slot-plan.ts';
import { askedText } from './price/answer.ts';
import {
  bestText,
  controlLines,
  detailLines,
  guideRows,
  indented,
  listedText,
  partWords,
  rowData,
  shownIn,
  titled,
  titleOf,
  type Shown,
} from './rows.ts';
import { handleText } from './shown.ts';
import type { LookListing } from './slot-looks.ts';
import type { KeptOut } from './types.ts';

type Printer = Shown<OwnSearch>;
type Found = LookListing & { readonly slot: string; readonly row: MeasuredRow };

/** How many lines of one kind a row prints, the rest stand in the data. */
const DETAILS = 4;

const KEPT_OUT = {
  gone: 'gone between the search and the reading',
  noPrice: 'with no price',
  noAccount: 'with no seller',
} as const satisfies Readonly<Record<keyof KeptOut, string>>;

const cappedLines = ({ build, slots: [{ looks }] }: OwnSearch): readonly string[] =>
  looks.countedOut
    ? [
        `${countedOutText(build.game)}. Ask again with a higher least sum (\`value.min\` of the weights) or more filters until it finds fewer`,
      ]
    : [];

const KINDS = ['gone', 'noPrice', 'noAccount'] as const;

const keptOutText = (keptOut: KeptOut): string => {
  const told = KINDS.filter((kind) => keptOut[kind] > 0).map(
    (kind) => `${String(keptOut[kind])} ${KEPT_OUT[kind]}`,
  );
  return after('. Not among them: ', told.join(', '));
};

const linkLines = (
  { slots: [{ looks }], own, build }: OwnSearch,
  { site }: TextParts,
): readonly string[] =>
  looks.looks.flatMap((look) => {
    const link = lookLinkText(site, build.game, look);
    const other =
      own.league !== null && own.league !== look.league
        ? [`The link you gave names the league ${own.league}, it was searched in ${look.league}`]
        : [];
    return link === null
      ? other
      : [
          `Link of this search: ${link}. It opens the same query, weights included. The order is not in a link: choose it on the page`,
          ...other,
        ];
  });

const searchedLines = (answer: OwnSearch, parts: TextParts): readonly string[] => {
  const { slots, own, spend, ruler } = answer;
  const [{ looks }] = slots;
  const { found, fetched, measured, refused } = countsOf(slots);
  const [look] = looks.looks;
  return [
    `Searched: ${listed(look?.league)}, by the query you gave${after('. Changed in it: ', own.changed.join('; '))}`,
    // The first line of the answer says it when nothing was found.
    ...(found === 0 || own.asked.length === 0 ? [] : [`It asks for ${askedWords(own.asked)}`]),
    `Listings: found ${numberText(found)}, read ${String(fetched)} in the order of the search, measured ${String(measured)}, without numbers ${String(refused)}${look === undefined ? '' : keptOutText(look.keptOut)}`,
    ...looks.leftOut.map((left) => `Left out: ${leftText(left)}`),
    ...linkLines(answer, parts),
    rulerText(ruler),
    ...bySquireLines(answer),
    ratesText(answer, parts),
    `Spent on the trade site: ${countText(spend.searches, 'search', 'searches')} and ${countText(spend.fetches, 'fetch', 'fetches')}`,
  ];
};

/** The score of the listing with what is worn now put on it. */
const dressedLines = (found: Found, { of }: Printer): readonly string[] => {
  const second = of(found)?.second;
  if (second?.kind === 'not-measured') {
    return [`With the worn runes and anoint: not measured, ${second.why}`];
  }
  if (second?.kind !== 'measured') {
    return [];
  }
  const { row, moved } = second;
  const score = row.score === null ? 'no score' : `score ${changeText(row.score)}`;
  return [`With ${partWords(moved)} moved over from the worn item: ${score}`];
};

/** What the numbers of a row do not say. A gain stands in its columns. */
const under = (found: Found, shown: Printer): readonly string[] => [
  ...detailLines(found.row, { most: DETAILS }).filter((line) => !line.startsWith('Better: ')),
  ...dressedLines(found, shown),
];

const brokenOf = ({ base, hold }: OwnSearch, { row }: Pick<Found, 'row'>) =>
  floorsBroken(hold, outputsAfter(base, row));

/** The lines each of several rows has: told once. */
const sharedOf = (rows: readonly Found[], shown: Printer): readonly string[] => {
  const [first, ...others] = rows.map((row) => under(row, shown));
  return first === undefined || others.length === 0
    ? []
    : first.filter((line) => others.every((lines) => lines.includes(line)));
};

type Parted = {
  readonly kept: readonly SlotGain[];
  /** Under a floor of the caller. */
  readonly under: readonly SlotGain[];
};

const parted = (answer: OwnSearch): Parted => {
  const rows = mainRows(answer);
  const isKept = (gain: SlotGain): boolean => brokenOf(answer, gain).length === 0;
  return { kept: rows.filter(isKept), under: rows.filter((gain) => !isKept(gain)) };
};

const rowParts = (shown: Printer): readonly string[] => {
  const { answer } = shown;
  const { kept, under: low } = parted(answer);
  const { notWearable, notModelled } = apartOf(answer.slots);
  const { noNumbers } = partsOf(answer.slots[0]);
  const shared = sharedOf([...kept, ...low, ...notWearable, ...notModelled], shown);
  const printed = (found: Found, rank: number | null): string => {
    const { row, listing } = found;
    const { listedAt, price } = listing;
    const { nowMs } = shown.parts;
    const named = { ...row, name: titleOf(found) };
    const floors = brokenOf(answer, found).map(({ text }) => text);
    return indented([
      rowText({ row: named, part: 'clean', figure: row.score, rank, equal: false }),
      `asks ${askedText(price)}; ${listedText(listedAt, nowMs)}; ${handleText(shown.of(found)?.handle)}`,
      ...(floors.length === 0 ? [] : [`Under a floor of \`hold\`: ${floors.join('; ')}`]),
      ...under(found, shown).filter((line) => !shared.includes(line)),
    ]);
  };
  const ranks = new Map(kept.map((gain, i) => [gain, i + 1]));
  const ranked = (wanted: (gain: SlotGain) => boolean): readonly string[] =>
    kept.filter(wanted).map((gain) => printed(gain, ranks.get(gain) ?? null));
  const breaks = ({ row }: SlotGain): boolean => !holdsEverywhere(row);
  const apart = (rows: readonly Found[]): readonly string[] =>
    rows.map((found) => printed(found, null));
  return [
    ...titled('Of every listing below', shared),
    ...titled(
      'Better as they read, and they break nothing that Path of Building checks',
      ranked((gain) => gain.score > 0 && !breaks(gain)),
    ),
    ...titled(
      notHeldTitle(answer),
      ranked((gain) => gain.score > 0 && breaks(gain)),
    ),
    ...titled(
      'Not better as they read',
      ranked((gain) => gain.score <= 0),
    ),
    ...titled('Apart, under a floor of `hold`', apart(low)),
    ...titled('Apart, cannot be worn today', apart(notWearable)),
    ...titled(
      'Apart, Path of Building has no model for what they do, so they have no rank',
      apart(notModelled),
    ),
    ...titled(
      'Not measured',
      noNumbers.map((found) => `- ${titleOf(found)}: ${found.row.reason?.message ?? ''}`),
    ),
  ];
};

const firstLine = (shown: Printer): string => {
  const { answer } = shown;
  const { slots } = answer;
  const [{ slot, looks }] = slots;
  if (looks.looks.length === 0) {
    const why = looks.leftOut.map(leftText).join('; ');
    return `${slot}: nothing was searched, so nothing is said of better items${after('. Left out: ', why)}`;
  }
  const { found, measured, refused } = countsOf(slots);
  const [best] = parted(answer).kept;
  if (best !== undefined && best.score > 0) {
    return bestText(best, shown);
  }
  if (found === 0) {
    return `${slot}: the trade site has no listing for this query${after('. It asks for ', askedWords(answer.own.asked))}`;
  }
  if (measured === 0) {
    const [why] = partsOf(slots[0]).noNumbers;
    return refused === 0
      ? `${slot}: no listing is measured yet`
      : `${slot}: none of the ${String(refused)} listings that were read could be measured. The first: ${why?.row.reason?.message ?? 'no reason was given'}`;
  }
  const nearest =
    best === undefined
      ? ''
      : `. The nearest is ${titleOf(best)}, ${changeText(best.score)}, asks ${askedText(best.listing.price)}, ${handleText(shown.of(best)?.handle)}`;
  const held = answer.hold.length === 0 ? '' : ' and keeps every floor of `hold`';
  return `${slot}: none of the ${String(measured)} measured listings of ${numberText(found)} found is better as it reads${held}${nearest}`;
};

/** What stands on every page. */
export const ownSearchHead = (
  answer: OwnSearch,
  parts: TextParts,
  stands: string,
): readonly string[] => [
  firstLine(shownIn(answer, parts)),
  ...cappedLines(answer),
  ...(answer.done ? [] : [stands]),
  ...(answer.ended === null
    ? []
    : [`Cut short, ${answer.ended}: what was measured until then is below, the rest is named`]),
];

export const ownSearchRows = (answer: OwnSearch, parts: TextParts): readonly string[] => {
  const shown = shownIn(answer, parts);
  return [
    ...answer.guide.first,
    ...guideRows(shown),
    ...stateNotes(answer),
    'How it was searched:',
    ...searchedLines(answer, parts),
    '',
    ...controlLines(shown),
    ...rowParts(shown),
  ];
};

export const ownSearchData = (answer: OwnSearch, parts: TextParts): object => {
  const shown = shownIn(answer, parts);
  const { slots, own, build, spend, rates, ruler, control, guide, hold, ended, done } = answer;
  const [{ slot, looks }] = slots;
  const { kept, under: low } = parted(answer);
  const { notWearable, notModelled } = apartOf(slots);
  const dataOf = (found: Found) => rowData(found, shown);
  const [look] = looks.looks;
  return {
    ...{ build: build.id, game: build.game, slot, done, ended },
    ...{
      query: own.body,
      changed_in_query: own.changed,
      asked: own.asked,
      league: look?.league ?? null,
    },
    link: look === undefined ? null : lookLinkText(parts.site, build.game, look),
    ...{ counts: countsOf(slots), not_read: look?.keptOut ?? null },
    counted_to_the_end: !looks.countedOut,
    left_out: looks.leftOut.map(leftText),
    ...{ spend, rates, ruler, control, hold },
    guide: { said: guide.first, rows: guide.rows },
    rows: kept.map(dataOf),
    apart: {
      under_a_floor: low.map((found) => ({ ...dataOf(found), under: brokenOf(answer, found) })),
      cannot_be_worn: notWearable.map(dataOf),
      not_modelled: notModelled.map(dataOf),
    },
    no_numbers: partsOf(slots[0]).noNumbers.map(({ row }) => row),
  };
};
