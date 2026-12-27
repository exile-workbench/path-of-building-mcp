// The answer of `outfit` as text and as data: the best set in the first line, then the sets with their items, the order to buy in, and how it was searched. It advises no purchase.
import type { Divine } from '@exile-workbench/contracts';
import { HIS_OUTPUT } from '../../answers/squire.ts';
import { numberText } from '../../answers/value.ts';
import { listOf } from '../../commands/words.ts';
import { itemTitle } from '../../compare/breaks.ts';
import { changeText, rowText } from '../../measure/order.ts';
import type { MeasuredRow, RowNumber } from '../../measure/row.ts';
import { lookedSlots, partsOf } from '../gains.ts';
import {
  countText,
  countedOutLines,
  cutText,
  headLines,
  lookText,
  notSearchedLines,
  type TextParts,
} from '../head.ts';
import { askedText } from '../price/answer.ts';
import { detailLines, indented, listedText, titled, titleOf } from '../rows.ts';
import { handleText } from '../shown.ts';
import { buildLines, unprovenLines } from '../unproven.ts';
import type { LeftOut } from '../slot-looks.ts';
import type { LookedSlot } from '../upgrade-types.ts';
import { CHEAPER_PRICE, MOST_OF_GAIN } from './choose.ts';
import { ELEMENTS, type Hold } from './rules.ts';
import { BANNER, type LowerFloor, type StateTold } from './states.ts';
import type { Dressed, Outfit, OutfitItem, OutfitSet, OutfitStep, RefusedThere } from './types.ts';

const ROLES = {
  best: 'the best found for the whole budget',
  cheaper: 'clearly cheaper, and it keeps most of the gain',
  other: 'another price',
} as const satisfies Readonly<Record<OutfitSet['role'], string>>;

const divineText = (price: Divine): string => `${numberText(price)} divine`;

const scoreText = ({ score }: MeasuredRow): string =>
  score === null ? 'no score' : `score ${changeText(score)}`;

const itemLine = (item: OutfitItem, nowMs: number): string => {
  const { slot, listing, worn } = item;
  return `- ${[
    `${slot}: ${titleOf(item)}`,
    `asks ${askedText(listing.price)}`,
    listedText(listing.listedAt, nowMs),
    handleText(item.handle),
    worn === null ? 'the slot is empty now' : `in place of ${itemTitle(worn)}`,
  ].join('; ')}`;
};

const dressedLines = (dressed: Dressed | null): readonly string[] => {
  if (dressed === null) {
    return [];
  }
  const title = 'With the runes and anoints of the worn items moved over';
  if (dressed.kind === 'not-measured') {
    return [`${title}: not measured, ${dressed.why}`];
  }
  const { row, broken } = dressed;
  const breaks = broken.length === 0 ? '' : `, but it breaks something: ${broken.join('; ')}`;
  return [`${title}: ${scoreText(row)}${breaks}. What moving them costs is not in the price`];
};

const measuredText = (row: MeasuredRow, name: string): string =>
  rowText({
    ...{ row: { ...row, name }, part: 'clean', figure: row.score, rank: null, equal: false },
  }).slice(2);

/** How many of the losses and of the gains are printed: of the best set, and of another one. */
const SHOWN = { best: 6, cheaper: 3, other: 3 } as const satisfies Readonly<
  Record<OutfitSet['role'], number>
>;

const setLines = (set: OutfitSet, nth: number, { nowMs }: TextParts): readonly string[] => {
  const { items, price, row, role, dressed } = set;
  const name = `Set ${String(nth)}, ${ROLES[role]}, ${countText(items.length, 'item', 'items')} for ${divineText(price)} in all`;
  return [
    '',
    indented([
      measuredText(row, name),
      ...items.map((item) => itemLine(item, nowMs)),
      ...detailLines(row, { most: SHOWN[role] }),
      ...dressedLines(dressed),
    ]),
  ];
};

const shortItem = (item: OutfitItem): string =>
  `${item.slot} ${titleOf(item)}, ${divineText(item.divine)}`;

const stepLine = ({ items, spent, row }: OutfitStep, i: number): string => {
  const together = items.length === 1 ? '' : 'change these together: ';
  return `${String(i + 1)}. ${together}${items.map(shortItem).join(' + ')}; ${divineText(spent)} spent by then, ${scoreText(row)}`;
};

const figureText = ({ what, now, after }: StateTold['figures'][number]): string => {
  const told = (value: number | null): string =>
    value === null ? 'not computed' : numberText(value);
  const type = ELEMENTS.find((each) => what === `${each}Resist`);
  const name = type === undefined ? what : `${type} resistance`;
  return `${name} ${told(after)} (${told(now)} without the set)`;
};

const lowerText = ({ stat, least, asked, has }: LowerFloor): string =>
  `${stat} at least ${numberText(least)} (asked ${numberText(asked)}, the build has ${numberText(has)})`;

/** What the best set has in the other states, and the option to ask them by. */
const BANNER_LINES = {
  held: [
    `This build counts a planted banner (${BANNER}), so the sets are held in the state with it down too, without being asked. States in \`also_in\` stand in its place, and an empty list switches it off`,
  ],
  off: [
    `This build counts a planted banner (${BANNER}): what the banner gives is gone when it is down, and the sets were not measured without it. Without \`also_in\` they are`,
  ],
  failed: [
    `This build counts a planted banner (${BANNER}): what the banner gives is gone when it is down. The build could not be measured with it down, so no set was held there`,
  ],
} as const satisfies Readonly<Record<NonNullable<Outfit['banner']>, readonly string[]>>;

const stateLines = ({ sets: [best], inStates, banner }: Outfit): readonly string[] => {
  const { names, measured, isCut, floors } = inStates;
  const own = banner === null ? [] : BANNER_LINES[banner];
  if (measured === 0) {
    return banner === 'held' ? [] : own;
  }
  const which = `${names.join('; ')} (${countText(measured, 'measurement', 'measurements')})`;
  return [
    ...titled(
      'Set 1 in the other states, measured, it breaks nothing that is protected there',
      (best?.states ?? []).map(
        ({ name, figures }) => `- ${name}: ${figures.map(figureText).join('; ')}`,
      ),
    ),
    best === undefined
      ? `Sets measured in these states too, of which none held: ${which}`
      : `Every set answered was measured in these states too: ${which}. Only the finalists were, the score is that of the build as given, and so are the steps of the order`,
    ...floors.map(
      ({ state, floors: lower }) =>
        `In ${state} the build itself is under a floor, so there the set is held to at least 99% of what the build has there: ${lower.map(lowerText).join('; ')}`,
    ),
    ...(isCut
      ? [
          'Not every finalist was measured in the other states, so a better or a cheaper set can be missing',
        ]
      : []),
    ...own,
  ];
};

const orderLines = ({ order }: Outfit): readonly string[] => {
  if (order === null) {
    return [];
  }
  const { steps, isProven } = order;
  const isGrouped = steps.some(({ items }) => items.length > 1);
  const why = isProven
    ? 'No single one of the items changed together holds alone at that step: it would break what is protected'
    : 'Not every order was measured, so one with smaller steps can exist';
  return titled('The order to buy set 1 in, each step measured with everything before it', [
    ...steps.map(stepLine),
    ...(isGrouped ? [why] : ['No step breaks what the build has now']),
  ]);
};

const holdText = ({ stat, least }: Hold): string => `${stat} at least ${numberText(least)}`;

const heldLine = ({ capped, squireHeld, hold, later, speed }: Outfit): string => {
  const kept = [
    ...(later ? [] : ['what its wearer needs to wear it']),
    'Spirit and the other costs',
    ...(capped.length === 0 ? [] : [`${capped.join(', ')} resistance at the cap`]),
    ...speed.map(
      (floor) =>
        `movement speed, ${holdText(floor)} (\`hold\` with a lower \`least\` for it stands in its place)`,
    ),
    ...[...squireHeld, ...hold].map(holdText),
  ];
  const left = later
    ? '. What its wearer needs to wear it is not kept: `later` lets in what cannot be worn yet'
    : '';
  return `Every set keeps: ${kept.join('; ')}${left}`;
};

const countsLine = ({ setsMeasured, counts }: Outfit): string => {
  const alone = counts.reduce((sum, { measured }) => sum + measured, 0);
  return `Measured in Path of Building: ${countText(alone, 'item', 'items')} alone and ${countText(setsMeasured, 'set', 'sets')}, each set whole with all its changes at once. Not every combination was, so a better set is possible: items that gain nothing alone and much together can be missed, and so can one that gives back an immunity another one takes`;
};

const blindLines = ({ withoutNumbers }: Outfit): readonly string[] => {
  if (withoutNumbers === null) {
    return [];
  }
  const { count, why } = withoutNumbers;
  return [
    `${countText(count, 'set', 'sets')} got no numbers from Path of Building and ${count === 1 ? 'is' : 'are'} left out, the first one because ${why}`,
  ];
};

/** Those with a search that was answered. */
const searchedSlots = ({ slots }: Outfit['found']): readonly LookedSlot[] =>
  lookedSlots(slots).filter(({ looks }) => looks.looks.length > 0);

const countOf = ({ slot, measured, tried }: Outfit['counts'][number]): string =>
  `${slot} ${String(measured)} and ${String(tried)}`;

const slotCounts = ({ counts, found }: Outfit): readonly string[] => {
  const looked = new Set(searchedSlots(found).map(({ slot }) => slot));
  const bare = counts.filter(({ slot, measured }) => looked.has(slot) && measured === 0);
  const tried = counts.filter(({ measured }) => measured > 0);
  return [
    ...(tried.length === 0 ? [] : [`Measured and tried in sets: ${listOf(tried.map(countOf))}`]),
    ...(bare.length === 0
      ? []
      : [
          `Nothing to buy was found, so the worn item stays: ${bare.map(({ slot }) => slot).join(', ')}`,
        ]),
  ];
};

/** The found items that stand in no set, with the reason. */
const unusedLines = ({ found }: Outfit): readonly string[] => {
  const parts = searchedSlots(found).map(partsOf);
  const [notModelled, notComparable, noNumbers] = [
    parts.flatMap((slot) => slot.notModelled).length,
    parts.flatMap((slot) => slot.notComparable).length,
    parts.flatMap((slot) => slot.noNumbers),
  ];
  const why = noNumbers[0]?.row.reason?.message ?? '';
  return [
    ...(notModelled === 0
      ? []
      : [
          `In no set, Path of Building has no model for what they do: ${countText(notModelled, 'item', 'items')}`,
        ]),
    ...(notComparable === 0
      ? []
      : [`In no set, the price cannot be compared: ${countText(notComparable, 'item', 'items')}`]),
    ...(noNumbers.length === 0
      ? []
      : [
          `In no set, Path of Building gave no numbers: ${countText(noNumbers.length, 'item', 'items')}, the first one because ${why}`,
        ]),
  ];
};

/** What cut the searches short, each reason once with its slots. */
const cutLines = ({ found, missed }: Outfit): readonly string[] => {
  const cut = searchedSlots(found).flatMap(({ slot, looks: { leftOut } }) =>
    leftOut.map((left: LeftOut) => ({
      slot,
      why: `${lookText(left.look)}: ${cutText(left.why)}`,
    })),
  );
  const same = [...Map.groupBy(cut, ({ why }) => why)].map(
    ([why, all]) => `Left out for ${[...new Set(all.map(({ slot }) => slot))].join(', ')}: ${why}`,
  );
  return [
    ...countedOutLines(searchedSlots(found)),
    ...same,
    ...missed.map(({ what, slots, why }) => `Left out for ${slots.join(', ')}: ${what}, ${why}`),
  ];
};

const refusedText = ({ measured, broken, blind }: RefusedThere): string => {
  const all = countText(measured, 'set', 'sets');
  const breaks =
    broken === null
      ? []
      : [
          broken.most.sets === measured
            ? `${String(measured)} of ${countText(measured, 'set breaks', 'sets break')} in ${broken.most.state}: ${broken.most.what}`
            : `${String(broken.sets)} of ${all} measured in the other states break something there, most often (${String(broken.most.sets)}) in ${broken.most.state}: ${broken.most.what}`,
        ];
  const late =
    blind === null
      ? []
      : [
          `${String(blind.sets)} of ${countText(measured + blind.sets, 'set', 'sets')} could not be measured in ${blind.state}: ${blind.why}`,
        ];
  return [...breaks, ...late].join('; ');
};

const firstLine = ({ sets, budget, setsMeasured, counts, inStates }: Outfit): string => {
  const [best] = sets;
  const under = `at most ${divineText(budget)}`;
  if (best !== undefined) {
    const { items, price, row } = best;
    return `The best set measured for ${under}: ${countText(items.length, 'item', 'items')} for ${divineText(price)}, ${changeText(row.score ?? 0)} by the score, ${damageText(row)}, and it breaks nothing that is protected`;
  }
  if (inStates.isWaiting) {
    return `No set for ${under} yet: the best ones are not measured in the other states yet`;
  }
  if (inStates.refused !== null) {
    return `No set for ${under}: ${refusedText(inStates.refused)}`;
  }
  const alone = counts.reduce((sum, { measured }) => sum + measured, 0);
  return alone === 0
    ? `No set for ${under}: no item was measured, so nothing is said of better ones`
    : `No set for ${under}: of the ${String(alone)} items alone and the ${String(setsMeasured)} sets measured none is better and keeps what the build has now`;
};

/** A cheaper set is asked for by name: its absence is said too. */
const cheaperLines = ({ sets }: Outfit): readonly string[] => {
  const [best] = sets;
  return best === undefined || sets.some(({ role }) => role === 'cheaper') || sets.length === 0
    ? []
    : [
        `No clearly cheaper set keeps most of the gain: of the sets that hold none costs at most ${numberText(CHEAPER_PRICE * 100)}% of set 1 and gives more than ${numberText(MOST_OF_GAIN * 100)}% of its gain`,
      ];
};

/** Why there is no set: the best by the score, with what stands against it. */
const brokenLines = ({ broken }: Outfit): readonly string[] =>
  broken === null
    ? []
    : [
        `The best by the score alone, ${scoreText(broken.row)} for ${divineText(broken.price)}, ${whyText(broken)}. It is ${broken.items.map(shortItem).join(' + ')}`,
      ];

const whyText = ({ why, noNumbers }: NonNullable<Outfit['broken']>): string => {
  if (why.length > 0) {
    return `breaks something: ${why.join('; ')}`;
  }
  return noNumbers === null
    ? 'was not measured in the other states'
    : `could not be measured in the other states: ${noNumbers}`;
};

/** Each damage the score counts, or that of the main skill where it counts none. */
const damageText = ({ columns }: MeasuredRow): string => {
  const all = columns.filter(({ stat }) => /(?:^|\.)CombinedDPS$/u.test(stat));
  const counted = all.filter(({ weight }) => weight !== 0);
  const shown = counted.length === 0 ? all.slice(0, 1) : counted;
  const said = shown.map(({ stat, relative }) => {
    const whose =
      shown.length > 1 && stat.startsWith(HIS_OUTPUT) ? "the Squire's damage" : 'damage';
    return `${whose} ${relative === null ? 'not compared' : changeText(relative)}`;
  });
  const isLower = shown.some(({ relative }) => typeof relative === 'number' && relative < 0);
  return [...said, ...(isLower ? ['so it lowers the damage'] : [])].join(', ');
};

const floorLines = ({ floors }: Outfit): readonly string[] =>
  floors.length === 0
    ? []
    : [
        `Kept without being asked, at most 1% less of each figure of the score and of each hit pool: ${floors.map(holdText).join('; ')}. For another floor give \`hold\` with a lower \`least\` for the same stat, and with \`by\` there is none`,
      ];

const cutShort = ({ found: { ended }, stopped }: Outfit): readonly string[] => [
  ...(ended === null
    ? []
    : [
        `Cut short, ${ended}: the best measured until then is below, what was not measured by then is missing`,
      ]),
  ...(stopped === null ? [] : [`Path of Building gave no more numbers: ${stopped}`]),
];

/** The answer as a model reads it, line by line. `stands` says how far a run is that still works. */
export const outfitRows = (answer: Outfit, parts: TextParts, stands: string): readonly string[] => {
  const { found, sets } = answer;
  const kept = notSearchedLines(found);
  return [
    firstLine(answer),
    ...(found.done ? [] : [stands]),
    ...floorLines(answer),
    ...cutShort(answer),
    ...sets.slice(0, 1).flatMap((set) => setLines(set, 1, parts)),
    ...stateLines(answer),
    ...orderLines(answer),
    ...sets.slice(1).flatMap((set, i) => setLines(set, i + 2, parts)),
    ...brokenLines(answer),
    ...cheaperLines(answer),
    ...titled('What the sets stand on', [
      heldLine(answer),
      countsLine(answer),
      ...blindLines(answer),
      ...slotCounts(answer),
      ...unusedLines(answer),
      ...unprovenLines(found),
      ...buildLines(found),
    ]),
    ...titled('How it was searched', [
      ...headLines(found, parts),
      ...cutLines(answer),
      ...(kept.length === 0 ? [] : ['A slot that was not searched keeps its worn item']),
    ]),
  ];
};

const itemData = (item: OutfitItem): object => ({
  ...{ slot: item.slot, title: titleOf(item), price: item.listing.price },
  handle: item.handle?.ok === true ? item.handle.value : null,
  ...{ listed_at: item.listing.listedAt, found_by: item.look },
  worn: item.worn === null ? null : itemTitle(item.worn),
});

/** JSON has no Infinity: an endless pool is held endless. */
const wholeOf = (least: number): RowNumber => (least === Infinity ? 'infinite' : least);

const floorData = ({ stat, least }: Hold): object => ({ stat, least: wholeOf(least) });

/** The answer as data. */
export const outfitData = (answer: Outfit): object => {
  const { found, sets, broken, order, counts, missed, setsMeasured, budget, hold } = answer;
  const { inStates, banner } = answer;
  const { build, spend, rates, ruler, control, ended, done } = found;
  return {
    ...{ build: build.id, game: build.game, budget_divine: budget, hold, done, ended },
    later: answer.later,
    ...{ spend, rates, ruler, control, sets_measured: setsMeasured, stopped: answer.stopped },
    sets_without_numbers: answer.withoutNumbers,
    ...{ floors: answer.floors.map(floorData), movement_speed: answer.speed },
    also_in: {
      ...inStates,
      floors: inStates.floors.map(({ state, floors }) => ({
        state,
        floors: floors.map((floor) => ({ ...floor, asked: wholeOf(floor.asked) })),
      })),
    },
    planted_banner: banner,
    held: { at_their_cap: answer.capped, squire: answer.squireHeld },
    sets: sets.map(({ role, price, items, row, dressed, states }) => ({
      ...{ role, price_divine: price, items: items.map(itemData), row, with_worn_parts: dressed },
      in_states: states,
    })),
    best_that_breaks:
      broken === null
        ? null
        : {
            ...{ price_divine: broken.price, items: broken.items.map(itemData) },
            ...{ row: broken.row, breaks: broken.why, no_numbers: broken.noNumbers },
          },
    order:
      order === null
        ? null
        : {
            every_order_measured: order.isProven,
            steps: order.steps.map(({ items, spent, row }) => ({
              ...{ items: items.map(itemData), spent_divine: spent, score: row.score },
            })),
          },
    ...{ slots: counts, not_sent: missed, not_searched: notSearchedLines(found) },
  };
};
