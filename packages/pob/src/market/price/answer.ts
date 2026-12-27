// The price door's answer as the price of an item, and a price in words: the amount never stands without its source, time, league and the lines it does not count.
import { DivineSchema, MoneySchema, type Divine } from '@exile-workbench/contracts';
import { lowerRollsText } from '@exile-workbench/contracts/coarse-roll';
import { agoText } from '../../answers/age.ts';
import { numberText } from '../../answers/value.ts';
import { listingPriceOf } from '../cap.ts';
import type { PriceDoorAnswer, RatesAnswer } from '../port.ts';
import {
  LOOK_MAX_AGE_MINUTES,
  type CorruptedCopies,
  type HandlePrice,
  type ItemPrice,
  type KnownPrice,
  type ListingPrice,
  type NotPriced,
  type NotSearchedLine,
  type PriceCertainty,
  type PricedCopies,
  type PriceSource,
  type SmallMoney,
} from '../types.ts';

const MINUTE_MS = 60_000;

/** What the one who asked knows of the item, beside the door's answer. */
export type AskedItem = Pick<KnownPrice, 'notSearched' | 'certainty' | 'warnings'>;

type AnswerDeps = {
  readonly rates: RatesAnswer | null;
  /** UTC epoch milliseconds, when the answer came. */
  readonly nowMs: number;
};

const lineText = ({ line, reason }: NotSearchedLine): string =>
  `"${line}" (${reason ?? 'no reason given'})`;

const linesText = (lines: KnownPrice['notSearched']): string => {
  if (lines === null) {
    return 'lines not searched: not known, the lines were not checked';
  }
  return `lines not searched: ${lines.length === 0 ? 'none' : lines.map(lineText).join('; ')}`;
};

/** The door's chaos in the game's small currency. Null when the answer holds no rate for it. */
const smallOf = (chaos: number, answer: PriceDoorAnswer): SmallMoney | null => {
  if (!('rates' in answer)) {
    return { amount: chaos, currency: 'chaos' };
  }
  const { exalted } = answer.rates;
  return exalted === undefined || exalted <= 0
    ? null
    : { amount: chaos / exalted, currency: 'exalted' };
};

const sourceOf = (answer: PriceDoorAnswer, divineOf: (chaos: number) => Divine): PriceSource => {
  const { band, basis, cached, comparables } = answer;
  return basis === 'exchange'
    ? { kind: 'poe.ninja', listings: null, soldOn: 'currency-exchange' }
    : {
        kind: cached ? 'archive' : 'trade',
        asks: comparables,
        band: band === null ? null : { low: divineOf(band.low), high: divineOf(band.high) },
      };
};

/** The time of the price itself: an exchange price is as old as its table, a replayed one as its run. */
const timeOf = (answer: PriceDoorAnswer, nowMs: number): number =>
  answer.basis === 'exchange' && 'ratesFrom' in answer
    ? answer.ratesFrom.downloadedMs
    : nowMs - answer.ageMinutes * MINUTE_MS;

const WHY_NONE = {
  'no-market': { code: 'no-market', text: 'nothing comparable is listed' },
  'no-mods': { code: 'nothing-to-search', text: 'no line of it can be searched' },
} as const;

/** The asks found set no price: the door's own reasons, and the two groups where identical copies stand apart. */
const asksSetNone = (
  answer: PriceDoorAnswer,
): Pick<NotPriced, 'text'> & { readonly code: 'too-few-asks' | 'identical-asks' } => {
  const why = answer.warnings.join('; ');
  const identical = 'identical' in answer ? answer.identical : undefined;
  if (identical === undefined) {
    return { code: 'too-few-asks', text: `no price from the asks found: ${why}` };
  }
  const { asks, unit, similar } = identical;
  const [low, high] = [numberText(similar.low), numberText(similar.high)];
  const range = low === high ? low : `${low} to ${high}`;
  return {
    code: 'identical-asks',
    text: `${why}; identical copies ask ${asks.map(numberText).join(', ')} ${unit}, similar items ${range} ${similar.unit}`,
  };
};

/** No price is a reason in words, never a worth of nothing. */
const noPrice = (answer: PriceDoorAnswer, { notSearched }: AskedItem): NotPriced => {
  const { status, spend } = answer;
  const lines = notSearched?.length === 0 ? '' : `, ${linesText(notSearched)}`;
  if (status === 'ok') {
    const text = `the price door answered with no amount${lines}`;
    const refusal = { ok: false, kind: 'other', text, retryAfterS: null, spend } as const;
    return { kind: 'not-priced', code: 'refused', text, refusal };
  }
  const { code, text } = status === 'insufficient_data' ? asksSetNone(answer) : WHY_NONE[status];
  return { kind: 'not-priced', code, text: `${text}${lines}` };
};

/** A price of copies with lower rolls is a guess, whatever else is known of the item. */
const certaintyOf = ({ lowerRolls }: PriceDoorAnswer, asked: PriceCertainty): PriceCertainty => {
  if (lowerRolls === undefined) {
    return asked;
  }
  const matched = `copies with lower rolls: ${lowerRollsText(lowerRolls)}`;
  return asked.kind === 'guess'
    ? { ...asked, matched: `${asked.matched}; ${matched}` }
    : { kind: 'guess', match: 'any-roll', matched };
};

export const itemPriceOf = (
  answer: PriceDoorAnswer,
  asked: AskedItem,
  { rates, nowMs }: AnswerDeps,
): ItemPrice => {
  const { price, status } = answer;
  if (status !== 'ok' || price === null) {
    return noPrice(answer, asked);
  }
  const worth = listingPriceOf(MoneySchema.parse(price), answer.divine, rates);
  const small = smallOf(price.amount, answer);
  if (worth.kind === 'not-comparable' || small === null) {
    return noPrice(answer, asked);
  }
  const { divine } = worth;
  return {
    kind: 'priced',
    divine,
    small,
    source: sourceOf(answer, (chaos) => DivineSchema.parse((chaos / price.amount) * divine)),
    certainty: certaintyOf(answer, asked.certainty),
    league: answer.league,
    atMs: timeOf(answer, nowMs),
    notSearched: asked.notSearched,
    warnings: [...answer.warnings, ...asked.warnings],
  };
};

/** A time with its age. */
export const whenText = (atMs: number, nowMs: number): string =>
  `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC, ${agoText(nowMs - atMs)}`;

/** When a listing was seen, and that it may be gone since. */
export const seenText = (seenAtMs: number, nowMs: number): string => {
  const sold =
    Math.floor((nowMs - seenAtMs) / MINUTE_MS) > LOOK_MAX_AGE_MINUTES ? ', may be sold' : '';
  return `seen ${whenText(seenAtMs, nowMs)}${sold}`;
};

/** A price under the band is the second cheapest ask; the band is then what a seller with time asks. */
const asksText = (
  { asks, band }: Extract<PriceSource, { readonly asks: number }>,
  price: Divine,
): string => {
  const on = `rests on ${String(asks)} asks`;
  if (band === null) {
    return on;
  }
  const range = `from ${numberText(band.low)} to ${numberText(band.high)} divine`;
  return price < band.low
    ? `${on} as the second cheapest, a seller who can wait asks ${range}`
    : `${on} ${range}`;
};

const sourceText = (source: PriceSource, price: Divine): string => {
  switch (source.kind) {
    case 'trade':
      return `source: trade, ${asksText(source, price)}`;
    case 'archive':
      return `source: archive, a search of before, ${asksText(source, price)}`;
    case 'poe.ninja': {
      const count =
        source.listings === null
          ? 'it counts no listings here'
          : `${String(source.listings)} listings`;
      return source.soldOn === 'currency-exchange'
        ? `source: poe.ninja, sold on the in-game currency exchange, not on the trade site`
        : `source: poe.ninja, ${count}`;
    }
  }
};

const certaintyText = (certainty: PriceCertainty): string => {
  switch (certainty.kind) {
    case 'sure':
      return 'sure';
    case 'guess':
      return `a guess (${certainty.match}), priced as ${certainty.matched}`;
    case 'calculated':
      return `calculated from ${certainty.from}`;
  }
};

/** Said once an answer, not in every row. */
export const CORRUPTED_RULE =
  'A unique of PoE2 is priced by copies that are not corrupted, unless its row says otherwise. Most crafting currency no longer works on a corrupted copy, and the corruption may have changed a line, taken one or added one: read it before you buy';

export const corruptedText = (corrupted: CorruptedCopies): string => {
  switch (corrupted.kind) {
    case 'listed': {
      const { cheapest, dearest, read, listed } = corrupted;
      const upTo = read === 1 ? '' : `, the ${String(read)} cheapest up to ${askedText(dearest)}`;
      const count = listed === null ? '' : ` (${numberText(listed)} listed)`;
      return `corrupted copies from ${askedText(cheapest)}${upTo}${count}`;
    }
    case 'none':
      return corrupted.among === null
        ? 'no other seller lists a corrupted copy'
        : `no corrupted copy among the ${String(corrupted.among)} cheapest that were read`;
    case 'not-known':
    case 'not-reached':
      return `what corrupted copies ask is not known: ${corrupted.why}`;
  }
};

const copiesTexts = (copies: PricedCopies | undefined): readonly string[] => {
  if (copies === undefined) {
    return [];
  }
  if (copies.of === 'corrupted') {
    return ['of corrupted copies'];
  }
  return [
    copies.of === 'not-corrupted'
      ? 'of copies that are not corrupted'
      : 'poe.ninja does not say whether it is of corrupted copies',
    copies.corrupted === null
      ? 'what corrupted copies ask was not reached'
      : corruptedText(copies.corrupted),
  ];
};

/** One price on one line. */
export const priceText = (price: ItemPrice, nowMs: number): string => {
  if (price.kind === 'not-priced') {
    return `not priced: ${price.text}`;
  }
  const { divine, small, source, certainty, copies, league, atMs, notSearched, warnings } = price;
  return [
    `${numberText(divine)} divine (${numberText(small.amount)} ${small.currency})`,
    certaintyText(certainty),
    ...copiesTexts(copies),
    sourceText(source, divine),
    `league ${league}`,
    `priced ${whenText(atMs, nowMs)}`,
    linesText(notSearched),
    ...warnings,
  ].join('; ');
};

/** What a seller asks, as listed and in divine. */
export const askedText = (price: ListingPrice): string => {
  const asked = `${numberText(price.asked.amount)} ${price.asked.currency}`;
  if (price.kind === 'not-comparable') {
    return `${asked}, price not comparable`;
  }
  return price.asked.currency === 'divine' ? asked : `${asked}, ${numberText(price.divine)} divine`;
};

/** The seller's own price and the price of the others, each on its line. */
export const handleText = ({ seller, others }: HandlePrice, nowMs: number): string =>
  [
    `asked by its seller: ${askedText(seller.price)}, ${seenText(seller.seenAtMs, nowMs)}`,
    `what others ask for items like it: ${priceText(others, nowMs)}`,
  ].join('\n');
