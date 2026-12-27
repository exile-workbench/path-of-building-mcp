// The answer of `upgrades` as text and as data: the first line answers, then how it was searched, then the rows in their parts. It advises no purchase.
import { agoText } from '../answers/age.ts';
import { numberText } from '../answers/value.ts';
import { after } from '../commands/words.ts';
import { itemTitle } from '../compare/breaks.ts';
import { rowLines } from '../compare/row-text.ts';
import { changeText, rowText } from '../measure/order.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import {
  apartOf,
  buildLists,
  lookedSlots,
  mainRows,
  partsOf,
  type ApartRows,
  type SlotGain,
} from './gains.ts';
import {
  countsOf,
  headLines,
  lookText,
  mustOnNothing,
  notSearchedLines,
  slotLines,
  type TextParts,
} from './head.ts';
import { askedText, priceText } from './price/answer.ts';
import { handleText, keyOf } from './shown.ts';
import type { LookListing } from './slot-looks.ts';
import { buildLines, unprovenLines } from './unproven.ts';
import type { FoundRows, PartPrice, SecondColumn, ShownParts, Upgrades } from './upgrade-types.ts';

export const listedText = (listedAt: string | null, nowMs: number): string =>
  listedAt === null
    ? 'when it was listed is not known'
    : `listed ${agoText(nowMs - Date.parse(listedAt))}`;

const textIn = (item: Readonly<Record<string, unknown>>, member: string): string => {
  const value = item[member];
  return typeof value === 'string' ? value : '';
};

export const titleOf = ({ listing: { item } }: Pick<LookListing, 'listing'>): string => {
  const title = itemTitle({ name: textIn(item, 'name'), base: textIn(item, 'typeLine') });
  return title === '' ? 'an item with no name' : title;
};

type Placed = LookListing & { readonly slot: string };

/** What the printing of every row needs. */
export type Shown<Answer extends FoundRows = Upgrades> = {
  readonly answer: Answer;
  readonly parts: TextParts;
  readonly of: (row: Placed) => ShownParts | undefined;
};

export const shownIn = <Answer extends FoundRows>(
  answer: Answer,
  parts: TextParts,
): Shown<Answer> => {
  const byKey = new Map(answer.shown.map((each) => [`${each.slot}, ${each.listingId}`, each]));
  return { answer, parts, of: (row) => byKey.get(keyOf(row)) };
};

/** The price, the age, the handle and the search of a listing. */
const listingText = (row: Placed, { of, parts, answer }: Shown): string =>
  [
    ...(answer.scope === 'all' ? [row.slot] : []),
    `asks ${askedText(row.listing.price)}`,
    listedText(row.listing.listedAt, parts.nowMs),
    handleText(of(row)?.handle),
    `from ${lookText(row.look)}`,
  ].join('; ');

/** What the titles of the parts and a row's first line say already. */
const SAID = /^(?:Breaks: |PoB counts this without: )/u;

/** A title with its lines on one line, the first `most` of them. */
const foldedText = ([title = '', ...lines]: readonly string[], most: number): string => {
  const left = lines.length - most;
  const more = left > 0 ? `; ${String(left)} more in the data` : '';
  return lines.length === 0 ? title : `${title} ${lines.slice(0, most).join('; ')}${more}`;
};

/** A row's details, each title with its lines on one line. */
export const detailLines = (
  row: MeasuredRow,
  { most = Infinity }: { readonly most?: number } = {},
): readonly string[] => {
  const isFigureless = row.losses.length + row.gains.length === 0 && row.zero === null;
  const sections: string[][] = [];
  // The names of every output that moved are PoB's own words: they stand in the data.
  for (const line of rowLines({ ...row, moved: [] }).slice(1)) {
    const last = sections.at(-1);
    if (line.startsWith('- ') && last !== undefined) {
      last.push(line.slice(2));
    } else {
      sections.push([line]);
    }
  }
  const folded = sections.map((lines) => foldedText(lines, most));
  return [
    ...folded.filter((line) => !SAID.test(line)),
    ...(isFigureless && row.moved.length > 0
      ? [`No shown figure moved, ${String(row.moved.length)} other ones did`]
      : []),
  ];
};

/** What keeps a row out of the parts that gain: the rest of it stands in the data. */
const wearLines = (row: MeasuredRow): readonly string[] =>
  detailLines(row).filter((line) => line.startsWith('Cannot be worn now: '));

export const partWords = (parts: readonly { readonly text: string }[]): string =>
  parts.map(({ text }) => `"${text}"`).join(', ');

const secondLines = (
  second: SecondColumn | null | undefined,
  name: string,
  pricesOf: (prices: readonly PartPrice[]) => readonly string[],
): readonly string[] => {
  if (second === null || second === undefined || second.kind === 'nothing-moves') {
    return [];
  }
  if (second.kind === 'not-measured') {
    return [`With the worn runes and anoint: not measured, ${second.why}`];
  }
  const { row, moved, stayed, prices } = second;
  const line = rowText({
    ...{ row: { ...row, name }, part: 'clean', figure: row.score, rank: 1, equal: false },
  });
  // The row above has the name already.
  const [, ...figures] = line.split(`${name}: `);
  return [
    `With the worn runes and anoint: ${figures.join('')}`,
    `Moved over from the worn item: ${partWords(moved)}${after('. No place for: ', partWords(stayed))}`,
    ...pricesOf(prices),
  ];
};

export const indented = (lines: readonly string[]): string =>
  lines.map((line, i) => (i === 0 ? line : `   ${line}`)).join('\n');

/** The prices of a worn item's parts are the same in every row of its slot, so they are printed once. */
const pricePrinter = ({
  nowMs,
}: TextParts): ((
  slot: string,
  rank: number,
  prices: readonly PartPrice[],
) => readonly string[]) => {
  const printed = new Map<string, number>();
  return (slot, rank, prices) => {
    const first = prices.filter(({ what }) => !printed.has(`${slot}, ${what}`));
    const before = prices.flatMap(({ what }) => {
      const at = printed.get(`${slot}, ${what}`);
      return at === undefined ? [] : [`${what} as in row ${String(at)}`];
    });
    for (const { what } of first) {
      printed.set(`${slot}, ${what}`, rank);
    }
    return [
      ...first.map(({ what, price }) => `Price of ${what}: ${priceText(price, nowMs)}`),
      ...(before.length === 0 ? [] : [`Price of ${before.join(', of ')}`]),
    ];
  };
};

type Printer = Shown & { readonly pricesOf: ReturnType<typeof pricePrinter> };

const rankedRow = (gain: SlotGain, rank: number, shown: Printer): string => {
  const name = titleOf(gain);
  const { row } = gain;
  return indented([
    rowText({ row: { ...row, name }, part: 'clean', figure: row.score, rank, equal: false }),
    listingText(gain, shown),
    ...detailLines(row),
    ...secondLines(shown.of(gain)?.second, name, (prices) =>
      shown.pricesOf(gain.slot, rank, prices),
    ),
  ]);
};

export const titled = (title: string, rows: readonly string[]): readonly string[] =>
  rows.length === 0 ? [] : ['', `${title}:`, ...rows];

const gainsOnlyDressed = (gain: SlotGain, { of }: Shown): boolean => {
  const second = of(gain)?.second;
  return (
    gain.score <= 0 &&
    second?.kind === 'measured' &&
    (second.row.score === 'infinite' ||
      (typeof second.row.score === 'number' && second.row.score > 0))
  );
};

const breaks = ({ row: { losses } }: Pick<SlotGain, 'row'>): boolean =>
  losses.some((loss) => loss.breaks);

/** The first list in its parts. A row keeps its number by the first column. */
const mainParts = (shown: Shown): readonly string[] => {
  const printer = { ...shown, pricesOf: pricePrinter(shown.parts) };
  const rows = mainRows(shown.answer).map((gain, i) => ({
    gain,
    text: () => rankedRow(gain, i + 1, printer),
  }));
  const of = (wanted: (gain: SlotGain) => boolean): readonly string[] =>
    rows.filter(({ gain }) => wanted(gain)).map(({ text }) => text());
  const dressed = (gain: SlotGain): boolean => gainsOnlyDressed(gain, shown);
  return [
    ...titled(
      'Better as they read, and they break nothing that Path of Building checks',
      of((gain) => gain.score > 0 && !breaks(gain)),
    ),
    ...titled(
      'Better by the score, and they break something',
      of((gain) => gain.score > 0 && breaks(gain)),
    ),
    ...titled('Better only with the worn runes and anoint on them', of(dressed)),
    ...titled(
      'Not better, the nearest of the measured ones',
      of((gain) => gain.score <= 0 && !dressed(gain)),
    ),
  ];
};

const byDivineRows = (shown: Shown): readonly string[] => {
  const { answer } = shown;
  if (answer.scope !== 'all') {
    return [];
  }
  const { byDivine, small } = buildLists(lookedSlots(answer.slots), answer.top);
  const rows = byDivine.map((gain, i) => {
    const each = `score ${changeText(gain.perDivine)} for each divine`;
    const loss = breaks(gain) ? ', and it breaks something' : '';
    return `${String(i + 1)}. ${titleOf(gain)}: ${each}, ${changeText(gain.score)} in all${loss}; ${listingText(gain, shown)}`;
  });
  return [
    ...titled('The same by the gain for each divine, as they read', rows),
    ...(small === 0
      ? []
      : [`Left out of that list, a gain under 1% of the score: ${String(small)}`]),
  ];
};

const counted = (title: string, all: number, shown: number): string =>
  all > shown ? `${title} (${String(shown)} of ${String(all)} shown)` : title;

const apartRows = (shown: Shown): readonly string[] => {
  const { answer } = shown;
  const apart: ApartRows = apartOf(lookedSlots(answer.slots));
  const of = <Found extends Placed>(
    title: string,
    rows: readonly Found[],
    text: (row: Found) => readonly string[],
  ): readonly string[] => {
    const few = rows.slice(0, answer.top);
    return titled(
      counted(title, rows.length, few.length),
      few.map((row) => indented(text(row))),
    );
  };
  const measured = (found: Placed & { readonly row: MeasuredRow }): readonly string[] => {
    const row = { ...found.row, name: titleOf(found) };
    return [
      rowText({ row, part: 'clean', figure: row.score, rank: null, equal: false }),
      listingText(found, shown),
      ...wearLines(row),
    ];
  };
  return [
    ...of('Apart, cannot be worn today', apart.notWearable, measured),
    ...of(
      'Apart, Path of Building has no model for what they do, so they have no rank',
      apart.notModelled,
      measured,
    ),
    ...of(
      'Apart, the price cannot be compared, so they were not measured',
      apart.notComparable,
      (row) => [`- ${titleOf(row)}: ${listingText(row, shown)}`],
    ),
  ];
};

export const bestText = (gain: SlotGain, shown: Pick<Shown, 'of'>): string => {
  const { slot, row, listing } = gain;
  const broken = row.losses.filter((loss) => loss.breaks).map(({ what }) => what);
  const safe =
    broken.length === 0
      ? 'and breaks nothing that Path of Building checks'
      : `but it breaks something: ${broken.join('; ')}`;
  return `${slot}: the best measured listing is ${titleOf(gain)}, ${changeText(gain.score)} by the score as it reads, asks ${askedText(listing.price)}, ${handleText(shown.of(gain)?.handle)}, ${safe}`;
};

/** The answer itself, on one line. */
const firstLine = (shown: Shown): string => {
  const { answer } = shown;
  const looked = lookedSlots(answer.slots);
  const where = answer.scope === 'all' ? 'The whole build' : (answer.slots[0]?.slot ?? 'The slot');
  if (looked.every(({ looks }) => looks.looks.length === 0)) {
    const [why = 'no slot was left to search'] = notSearchedLines(answer);
    return `${where}: nothing was searched, so nothing is said of better items. ${why}`;
  }
  const main = mainRows(answer);
  const [best] = main;
  if (best !== undefined && best.score > 0) {
    return bestText(best, shown);
  }
  const nothing =
    looked.length === 1 ? looked.map(mustOnNothing).find((why) => why !== null) : null;
  if (nothing !== null && nothing !== undefined) {
    return `${where}: ${nothing}`;
  }
  const { measured, found } = countsOf(looked);
  const tried = main.filter((gain) => shown.of(gain)?.second?.kind === 'measured');
  const dressed = tried.filter((gain) => gainsOnlyDressed(gain, shown)).length;
  const also =
    tried.length === 0
      ? ''
      : ` With the worn runes and anoint on them, ${String(dressed)} of the ${String(tried.length)} that take them are`;
  return `${where}: none of the ${String(measured)} measured listings of ${numberText(found)} found is better as it reads.${also}`;
};

/** The character as it is, and the row that proves the measuring: nothing changed, nothing moved. */
export const controlLines = ({
  answer,
}: {
  readonly answer: Pick<Upgrades, 'control'> & Pick<FoundRows, 'slots'>;
}): readonly string[] => {
  const worn = lookedSlots(answer.slots).map(({ slot, worn: item }) =>
    item === null ? `${slot} is empty` : `${slot}: ${itemTitle(item)}`,
  );
  return [
    ...(worn.length === 0 ? [] : [`Worn now: ${worn.join('; ')}`]),
    rowText({
      row: { ...answer.control, name: 'The build as it is, measured the same way' },
      ...{ part: 'clean', figure: answer.control.score, rank: null, equal: false },
    }),
  ];
};

export const guideRows = ({
  answer,
}: {
  readonly answer: Pick<Upgrades, 'guide'>;
}): readonly string[] =>
  titled(
    "The guide's item, outside the order and the counts",
    answer.guide.rows.flatMap((row) =>
      row.reason === null
        ? [
            indented([
              rowText({ row, part: 'clean', figure: row.score, rank: null, equal: false }),
              ...detailLines(row),
            ]),
          ]
        : [],
    ),
  );

/** The answer as a model reads it, line by line. `stands` says how far a run is that still works. */
export const upgradesRows = (
  answer: Upgrades,
  parts: TextParts,
  stands: string,
): readonly string[] => {
  const shown = shownIn(answer, parts);
  const { ended, done, guide } = answer;
  return [
    ...guide.first,
    firstLine(shown),
    ...(done ? [] : [stands]),
    ...(ended === null
      ? []
      : [`Cut short, ${ended}: what was measured until then is below, the rest is named`]),
    ...unprovenLines(answer),
    ...buildLines(answer),
    ...guideRows(shown),
    '',
    'How it was searched:',
    ...headLines(answer, parts),
    '',
    ...controlLines(shown),
    ...mainParts(shown),
    ...byDivineRows(shown),
    ...apartRows(shown),
    ...titled('Slot by slot', slotLines(answer, parts)),
  ];
};

/** A row of an answer as data. */
export const rowData = (
  found: Placed & { readonly row?: Row },
  shown: Pick<Shown, 'of'>,
): Readonly<Record<string, unknown>> => {
  const own = shown.of(found);
  return {
    ...{ slot: found.slot, title: titleOf(found) },
    handle: own?.handle.ok === true ? own.handle.value : null,
    ...{ price: found.listing.price, listed_at: found.listing.listedAt, found_by: found.look },
    ...{ row: found.row ?? null, with_worn_parts: own?.second ?? null },
  };
};

/** The answer as data. The weights, the gains they are made of and the floor stay out: none of them is a measured row. */
export const upgradesData = (answer: Upgrades, parts: TextParts): object => {
  const shown = shownIn(answer, parts);
  const dataOf = (found: Placed & { readonly row?: Row }) => rowData(found, shown);
  const looked = lookedSlots(answer.slots);
  const apart = apartOf(looked);
  const { byDivine, small } = buildLists(looked, answer.top);
  const { build, spend, cap, must, rates, ruler, guide, control, ended, done } = answer;
  return {
    ...{ build: build.id, game: build.game, slots_asked: answer.scope, done, ended },
    ...{ spend, must, rates, ruler, control, budget_divine: cap?.divine ?? null },
    guide: { said: guide.first, rows: guide.rows },
    rows: mainRows(answer).map(dataOf),
    ...(answer.scope === 'all'
      ? {
          by_divine: byDivine.map((gain) => ({
            ...dataOf(gain),
            score_per_divine: gain.perDivine,
          })),
          small_gains_left_out: small,
        }
      : {}),
    apart: {
      cannot_be_worn: apart.notWearable.map(dataOf),
      not_modelled: apart.notModelled.map(dataOf),
      price_not_comparable: apart.notComparable.map(dataOf),
    },
    slots: answer.slots.map((slot) =>
      slot.kind === 'looked'
        ? {
            ...{ slot: slot.slot, counts: countsOf([slot]), limits: slot.plan.limits },
            ...{ needs: slot.plan.needs, loosened: slot.looks.loosened },
            counted_to_the_end: !slot.looks.countedOut,
            uniques: slot.looks.uniques?.counts ?? null,
            no_numbers: partsOf(slot).noNumbers.map(({ row }) => row),
          }
        : { slot: slot.slot, not_searched: notSearchedLines({ slots: [slot] }) },
    ),
  };
};
