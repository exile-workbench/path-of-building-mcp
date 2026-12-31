// The head of `upgrades`: what was searched, under which limits, what was found, what it cost, and what was left out.
import type { Game } from '@exile-workbench/contracts';
import { isOld } from '../answers/age.ts';
import { numberText, plainText } from '../answers/value.ts';
import { after, firstOf } from '../commands/words.ts';
import { itemTitle } from '../compare/breaks.ts';
import { changeText, rulerText } from '../measure/order.ts';
import { lookedSlots, partsOf } from './gains.ts';
import { needsNote } from './in-states.ts';
import { lookLinkText } from './link.ts';
import { foundBy } from './look-pages.ts';
import type { MarketRefusal } from './port.ts';
import { CORRUPTED_RULE, priceText, whenText } from './price/answer.ts';
import { corruptedAmong, withCorrupted } from './price/corrupted-copies.ts';
import { COUNT_END } from './repairs.ts';
import type { CutShort, LeftOut, SlotLooks } from './slot-looks.ts';
import type {
  CorruptedCopies,
  ItemPrice,
  KnownPrice,
  LookId,
  LookResult,
  Loosened,
  MustCount,
  Need,
  SlotPlan,
} from './types.ts';
import type {
  FoundSlot,
  LookedSlot,
  PlanNotes,
  SlotOutcome,
  SquireReason,
  Upgrades,
} from './upgrade-types.ts';

/** What the text needs beside the answer. */
export type TextParts = {
  /** The trade site's origin. */
  readonly site: string;
  /** The wall clock, UTC epoch milliseconds. */
  readonly nowMs: number;
};

const LOOKS = {
  'best-sum': 'the search by the biggest weight',
  cheapest: 'the search by the lowest price',
  'raised-floor': 'the search by the biggest weight with a higher floor',
  'raised-again': 'the search by the biggest weight with a still higher floor',
  'without-needs': 'the search without what the slot must keep',
  'must-unique': 'the search for the uniques with the must lines',
  'unique-1': 'the search for the best unique',
  'unique-2': 'the search for the second best unique',
  corrupted: 'the search for the corrupted copies',
  'without-cap': 'the count without the budget',
  own: 'the search as asked',
} as const satisfies Readonly<Record<LookId, string>>;

export const lookText = (look: LookId): string => LOOKS[look];

const refusalText = ({ text, retryAfterS }: MarketRefusal): string =>
  retryAfterS === null ? text : `${text}, ask again in ${String(retryAfterS)} s`;

export const cutText = (why: CutShort): string => {
  switch (why.kind) {
    case 'refused':
      return refusalText(why.refusal);
    case 'limit':
      return 'this answer had spent all the searches or fetches it may';
    case 'cancelled':
      return `the run ended, ${why.text}`;
    case 'not-measured':
      return `Path of Building gave no numbers: ${why.refusal.message}`;
    case 'no-sum':
      return 'the site printed no sum to set a higher floor by';
  }
};

export const leftText = ({ look, page, why }: LeftOut): string => {
  const from = page === 1 ? '' : ` from page ${String(page)} on`;
  return `${lookText(look)}${from}: ${cutText(why)}`;
};

const needText = (need: Need): string => {
  switch (need.kind) {
    case 'resistance':
      return `${numberText(need.min)}% ${need.element} resistance`;
    case 'weapon-dps':
      return `${numberText(need.min)} damage per second of the weapon`;
    case 'links':
      return `${String(need.min)} linked sockets`;
  }
};

const wearText = (limits: SlotPlan['limits']): string => {
  switch (limits.kind) {
    case 'later':
      return 'what can be worn only later is let in, as asked';
    case 'level':
      return `level at most ${String(limits.level)}`;
    case 'level-and-attributes': {
      const { level, str, dex, int } = limits;
      return `needs at most level ${String(level)}, Strength ${String(str)}, Dexterity ${String(dex)}, Intelligence ${String(int)}`;
    }
  }
};

/** The limits of a slot with their values. */
const limitsText = ({ needs, limits, floor }: SlotPlan, answer: Pick<Upgrades, 'states'>): string =>
  [
    wearText(limits),
    needs.length === 0
      ? 'nothing the slot must keep'
      : `the slot must keep ${needs.map(needText).join(', ')}${needsNote(answer)}`,
    ...(floor === null ? [] : ['not below the worn item by weight']),
  ].join('; ');

/** What the site counts for the looks of a slot. They overlap, so the biggest one. */
const foundIn = ({ looks }: Pick<FoundSlot, 'looks'>): number =>
  Math.max(0, ...looks.looks.map(({ total, idsAvailable }) => total ?? idsAvailable));

/** A must line that no item of the slot can have. Null when there is none, when the site found an item, or before it answered every search this rests on. */
export const mustOnNothing = (slot: LookedSlot): string | null => {
  const { notes, looks, plan } = slot;
  const onNone = new Set(looks.uniques?.onNone);
  const needed = ['best-sum', 'must-unique', ...(plan.cap === null ? [] : ['without-cap'])];
  const answered = needed.every((id) => looks.looks.some(({ look }) => look === id));
  const isNone = answered && foundIn(slot) === 0;
  const lines = isNone ? notes.mustNotOfKind.filter((line) => onNone.has(line)) : [];
  const named = lines.map((line) => `"${line}"`).join(' or ');
  return lines.length === 0
    ? null
    : `no item for ${slot.slot} has ${named}: Path of Building lists it for no item of this kind and on no unique, and the trade site found none`;
};

type Counts = Readonly<Record<'found' | 'fetched' | 'measured' | 'aboveCap' | 'refused', number>>;

const countsIn = (slot: Pick<FoundSlot, 'looks'>): Counts => {
  const { looks } = slot;
  const { noNumbers } = partsOf(slot);
  return {
    found: foundIn(slot),
    fetched: new Set(looks.looks.flatMap(({ listings }) => listings.map(({ id }) => id))).size,
    measured: looks.rows.length - noNumbers.length,
    aboveCap: looks.aboveCap,
    refused: noNumbers.length,
  };
};

export const countsOf = (slots: readonly Pick<FoundSlot, 'looks'>[]): Counts => {
  const all = slots.map(countsIn);
  const of = (name: keyof Counts): number => all.reduce((sum, counts) => sum + counts[name], 0);
  return {
    ...{ found: of('found'), fetched: of('fetched'), measured: of('measured') },
    ...{ aboveCap: of('aboveCap'), refused: of('refused') },
  };
};

const countsText = ({ found, fetched, measured, aboveCap, refused }: Counts): string =>
  `found ${numberText(found)}, fetched ${String(fetched)}, measured ${String(measured)}, above the budget ${String(aboveCap)}, without numbers ${String(refused)}`;

const FILTERS = { needs: 'what the slot must keep', cap: 'the budget' } as const;

const loosenedText = ({ filter, aboveRaisedFloor, withIt, withoutIt }: Loosened): string => {
  const [few, many] = [numberText(withIt), numberText(withoutIt)];
  if (aboveRaisedFloor) {
    return `Above the raised floor the site found ${few}. The same search without ${FILTERS[filter]} finds ${many}`;
  }
  return withoutIt > withIt
    ? `In the way was ${FILTERS[filter]}: with it the site found ${few}, without it ${many}`
    : `Not in the way was ${FILTERS[filter]}: with it the site found ${few}, without it ${many}`;
};

/** Both counts are of the same items only where rares cannot have the line: a search for rares leaves those below the worn item out. */
const mustCountText = (
  { any, rares, uniques }: MustCount,
  { mustNotOfKind }: Pick<PlanNotes, 'mustNotOfKind'>,
): string => {
  if (mustNotOfKind.length > 0 && rares !== null && uniques !== null) {
    const withIt = rares + uniques;
    return `${any > withIt ? 'In' : 'Not in'} the way was the budget: with it the site found ${numberText(withIt)}, without it ${numberText(any)}, rares and uniques together`;
  }
  const told = (count: number | null): string =>
    count === null ? 'an unknown number of' : numberText(count);
  return `Without the budget the site has ${numberText(any)} items with the must lines, rares and uniques, also those below the worn item by weight. Under it the searches found ${told(rares)} rares and ${told(uniques)} uniques`;
};

const UNTRIED = {
  must: 'the must lines',
  level: 'the level',
  attributes: 'the attributes',
} as const;

const NAMED = 5;

const namesText = (lines: PlanNotes['unweighed']): string =>
  firstOf(
    lines.map(({ text }) => `"${plainText(text)}"`),
    NAMED,
    '; ',
  );

/** The texts that are there. */
const said = (texts: readonly (string | null)[]): readonly string[] =>
  texts.filter((text) => text !== null);

/** By the last search with a higher floor. */
const raisedFound = ({ looks }: SlotLooks): number => {
  const last = looks.findLast(({ look }) => look === 'raised-floor' || look === 'raised-again');
  return last === undefined ? 0 : foundBy(last);
};

/** What a search with weights is worth where the site stopped to count. */
export const countedOutText = (game: Game): string =>
  `The site counts no further than ${numberText(COUNT_END[game])}, and what it showed is not the best of all it has: better ones can be missing`;

/** The same of several slots, told once. */
export const countedOutLines = (slots: readonly LookedSlot[]): readonly string[] => {
  const some = slots.filter(({ looks }) => looks.countedOut);
  const [first] = some;
  return first === undefined
    ? []
    : [`${countedOutText(first.plan.row.game)}. So for ${some.map(({ slot }) => slot).join(', ')}`];
};

const noteLines = ({ notes, looks, plan }: LookedSlot): readonly string[] => {
  const { unweighed, notListed, noFloor, namesNotRead } = notes;
  const { lines, raisedFloor, countedOut, loosened, mustCount, untried } = looks;
  return said([
    namesNotRead === null
      ? null
      : `The item names were not read, so the base and the unique were asked as Path of Building writes them: ${namesNotRead}`,
    unweighed.length === 0
      ? null
      : `Lines whose worth to this build is not known, so an item can be better by one of them: ${namesText(unweighed)}`,
    notListed.length === 0
      ? null
      : `Lines that help this build and cannot be asked of the trade site: ${namesText(notListed)}`,
    noFloor === null
      ? null
      : `The worn item set no floor for the search, its lines were not read: ${noFloor}`,
    lines.halved
      ? `The site refused the search as too complex, so it was sent with the better half of the lines, ${String(lines.sent)}`
      : null,
    raisedFloor === null
      ? null
      : `The site found too many to sort them all, so the search was sent again for the better ones, with a sum of ${numberText(raisedFloor)} at the least: ${numberText(raisedFound(looks))} found`,
    countedOut
      ? `${countedOutText(plan.row.game)}. \`search\` takes the link of the search and a query with a higher least sum`
      : null,
    ...loosened.map(loosenedText),
    mustCount === null ? null : mustCountText(mustCount, notes),
    untried.length === 0
      ? null
      : `Not tried without: ${untried.map((each) => UNTRIED[each]).join(', ')}`,
  ]);
};

const NOT_LOOKED_UP: CorruptedCopies = {
  kind: 'not-known',
  why: 'it was not looked up on the market',
} as const;

const uniqueLines = (
  { looks: { uniques, looks } }: LookedSlot,
  { nowMs }: TextParts,
): readonly string[] => {
  if (uniques === null) {
    return ['The uniques were not measured'];
  }
  const { best, measured, byLines, counts, pricesRefused } = uniques;
  const lookOf = (nth: number): LookResult | undefined =>
    looks.find((each) => each.look === `unique-${String(nth + 1)}`);
  const onMarket = (nth: number): string => {
    const look = lookOf(nth);
    return look === undefined
      ? 'not looked up on the market'
      : `${numberText(look.total ?? look.idsAvailable)} on the market for instant buyout`;
  };
  // Its look took both kinds of copies, so it holds what the corrupted ones ask at no search more.
  const besideCorrupted = (price: KnownPrice, nth: number): ItemPrice => {
    if (price.copies === undefined) {
      return price;
    }
    const look = lookOf(nth);
    return withCorrupted(price, look === undefined ? NOT_LOOKED_UP : corruptedAmong(look));
  };
  const unproven = measured
    .filter(({ row }) => row.status === 'not-modelled')
    .map(({ name }) => name);
  const told = measured.filter(({ name }) => !byLines.includes(name)).length;
  const beat = `${String(told)} of ${String(counts.offered)} measured, ${String(counts.beatWorn)} better than what is worn`;
  return [
    ...(pricesRefused === null
      ? []
      : [`The uniques have no prices: ${refusalText(pricesRefused)}`]),
    `Uniques that Path of Building knows: ${beat}, ${String(counts.noPrice)} with no price, ${String(counts.aboveCap)} above the budget`,
    ...(byLines.length === 0
      ? []
      : [
          `Not measured by their lines, which differ from copy to copy: ${byLines.join(', ')}. Ask with the line you want in \`must\``,
        ]),
    ...best.map(({ name, base, price, row }, nth) => {
      const score = row.score === null ? 'no score' : `score ${changeText(row.score)}`;
      return `Unique ${itemTitle({ name, base })}: ${score}; ${onMarket(nth)}; ${priceText(besideCorrupted(price, nth), nowMs)}`;
    }),
    ...(unproven.length === 0
      ? []
      : [
          `The main effect of these uniques is not in the numbers, so better or worse is not proven for them: ${firstOf(unproven, NAMED)}`,
        ]),
  ];
};

const slotHead = (slot: LookedSlot, answer: Upgrades, parts: TextParts): readonly string[] => {
  const { plan, looks } = slot;
  const nothing = mustOnNothing(slot);
  return [
    `Limits: ${limitsText(plan, answer)}`,
    nothing === null ? `Listings: ${countsText(countsIn(slot))}` : `Listings: ${nothing}`,
    ...noteLines(slot),
    ...uniqueLines(slot, parts),
    ...looks.leftOut.map((left) => `Left out: ${leftText(left)}`),
    ...looks.looks.flatMap((look) => {
      const link = lookLinkText(parts.site, answer.build.game, look);
      return link === null ? [] : [`Link of ${lookText(look.look)}: ${link}`];
    }),
  ];
};

const outcomeText = (outcome: Exclude<SlotOutcome, LookedSlot>): string => {
  switch (outcome.kind) {
    case 'not-weighed':
      return `the run ended while the worth of its lines was measured, after ${String(outcome.weighed)} of them. The same question again goes on from there`;
    case 'refused':
      return outcome.refusal.message;
    case 'skipped':
      return outcome.why;
  }
};

/** The slots with no search, each reason once. */
export const notSearchedLines = ({ slots }: Pick<Upgrades, 'slots'>): readonly string[] => {
  const all = slots.flatMap((slot) => {
    if (slot.kind !== 'looked') {
      return [{ slot: slot.slot, why: outcomeText(slot) }];
    }
    const [first] = slot.looks.leftOut;
    return slot.looks.looks.length === 0 && first !== undefined
      ? [{ slot: slot.slot, why: cutText(first.why) }]
      : [];
  });
  return [...Map.groupBy(all, ({ why }) => why)].map(
    ([why, same]) => `Not searched: ${same.map(({ slot }) => slot).join(', ')}: ${why}`,
  );
};

type Rates = NonNullable<Upgrades['rates']>;

const divineText = (rates: Rates): string => {
  if ('perDivine' in rates) {
    const { exalted, chaos } = rates.perDivine;
    return `${numberText(exalted)} exalted or ${numberText(chaos)} chaos`;
  }
  const chaos = new Map(Object.entries(rates.rates)).get('divine');
  return chaos === undefined ? 'not known in chaos' : `${numberText(chaos)} chaos`;
};

export const ratesText = (
  { rates, ratesRefused }: Pick<Upgrades, 'rates' | 'ratesRefused'>,
  { nowMs }: Pick<TextParts, 'nowMs'>,
): string => {
  if (rates === null) {
    const why = ratesRefused === null ? 'no reason was given' : refusalText(ratesRefused);
    return `Rates: none, ${why}. Only a price in divine is comparable`;
  }
  const atMs = Date.parse(rates.fetchedAt);
  const old = isOld(nowMs - atMs)
    ? '. OLD: more than a day, so every price in divine here can be wrong by now'
    : '';
  return `Rates: 1 divine is ${divineText(rates)}, by poe.ninja, league ${rates.league}, ${whenText(atMs, nowMs)}${old}`;
};

/** What the ids of the must lines leave out. */
export const MUST_ASKS =
  'asked for by the id of its explicit line where the trade site has one, so an item that has it only by an implicit or a rune is not found';

const budgetText = ({ cap, must }: Upgrades): string => {
  const budget = cap === null ? 'no budget was given' : `at most ${numberText(cap.divine)} divine`;
  const lines = must.map((line) => `"${line}"`).join(' and ');
  const asked = after(', ', lines === '' ? '' : MUST_ASKS);
  return `${budget}${after('; every item has ', lines)}${asked}`;
};

export const listed = (league: string | undefined): string =>
  `listings with an instant buyout only${after(', league ', league ?? '')}`;

export const countText = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

const BY_SQUIRE = {
  'his-slot': 'the slot is his',
  'his-and-own': 'some of the slots are his',
  'his-damage': 'his damage is the damage of this build',
} as const satisfies Readonly<Record<SquireReason, string>>;

export const bySquireLines = ({ bySquire }: Pick<Upgrades, 'bySquire'>): readonly string[] =>
  bySquire === null
    ? []
    : [
        `No \`by\` was given, and ${BY_SQUIRE[bySquire]}: the score goes by his numbers. Name \`by\` for another one`,
      ];

/** Said once for all the slots, where a unique with a price of its own kind of copies stands. */
const corruptedRule = ({ slots, cap }: Upgrades): readonly string[] =>
  lookedSlots(slots).some(({ looks }) =>
    (looks.uniques?.measured ?? []).some(({ price }) => price.copies !== undefined),
  )
    ? [
        [
          CORRUPTED_RULE,
          ...(cap === null
            ? []
            : [
                'The budget is held against that price, so a corrupted copy of a unique above it can still be within it',
              ]),
        ].join('. '),
      ]
    : [];

/** How it was searched. For a whole build the counts are of all its slots, and each slot has its own line in `slotLines`. */
export const headLines = (answer: Upgrades, parts: TextParts): readonly string[] => {
  const looked = lookedSlots(answer.slots);
  const counts = countsOf(looked);
  const { searches, fetches } = answer.spend;
  const league = looked.flatMap(({ looks }) => looks.looks).at(0)?.league;
  return [
    `Searched: ${listed(league)}; ${budgetText(answer)}`,
    `The search looked at the ${String(counts.measured)} best by weight, a better item outside them is possible. The weight is a guess of what a line is worth here, the scores are measured`,
    rulerText(answer.ruler),
    ...bySquireLines(answer),
    ...corruptedRule(answer),
    ratesText(answer, parts),
    `Spent on the trade site: ${countText(searches, 'search', 'searches')} and ${countText(fetches, 'fetch', 'fetches')}`,
    ...(answer.scope === 'slot'
      ? looked.flatMap((slot) => slotHead(slot, answer, parts))
      : [`Listings of all the slots: ${countsText(counts)}`, ...countedOutLines(looked)]),
    ...notSearchedLines(answer),
  ];
};

/** For a whole build how each slot was searched, a line each. */
export const slotLines = (answer: Upgrades, parts: TextParts): readonly string[] =>
  answer.scope === 'slot'
    ? []
    : lookedSlots(answer.slots)
        .filter(({ looks }) => looks.looks.length > 0)
        .map((slot) => `${slot.slot}. ${slotHead(slot, answer, parts).join('. ')}`);
