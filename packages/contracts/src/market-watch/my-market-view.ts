// The My market view of the Hub's screen and the overlay's widget: pure rows, triage groups, cells, rounding, sort and filter, no vue.
// The verdict, target and cut are the market watch's: this file only paints them.
import type { ListingId } from '../common/ids.ts';
import { countText, MISSING, numberText, priceAmount, shortUnit } from '../common/number-text.ts';
import { fmtAgo, fmtDateTime, hasTime } from '../common/time-text.ts';
import type { HubGame } from '../hub/screen.ts';
import type { ItemSummary } from '../sell/index.ts';
import { GAME_LABEL } from '../settings/league-notice.ts';
import type { MyMarketAnswer, MyMarketRow } from './my-market.ts';

const CUT_TIP = 'no cut schedule: set one in Configure under Market watch';

export const emptyMarketText = (game: HubGame): string =>
  `no ${GAME_LABEL[game]} listing tracked in this league`;

/** One answer row with its item: label the item's, else the listing id. */
export type MarketRow = {
  readonly row: MyMarketRow;
  readonly label: string;
  readonly sub: string | null;
  readonly mods: readonly string[];
  /** The answer's position: every sort's tie-break. */
  readonly index: number;
};

export type Ink = 'pos' | 'neg' | 'warn' | 'dim' | null;

export type Cell = {
  readonly text: string;
  readonly ink: Ink;
  readonly tip: string | null;
  /** The bare number a copy button writes, null with no copy. */
  readonly copy: string | null;
};

/** The next cut: when it falls due stands before its amount. */
export type CutCell = Cell & { readonly lead: string | null };

export type VerdictCell = Cell & {
  /** A verdict cell always explains itself: its column cuts a long reason. */
  readonly tip: string;
  readonly badge: 'muted' | 'pos' | 'danger' | null;
};

export const marketRows = (
  answer: MyMarketAnswer,
  items: ReadonlyMap<ListingId, ItemSummary | null>,
): readonly MarketRow[] =>
  answer.rows.map((row, index) => {
    const item = items.get(row.listingId) ?? null;
    return {
      row,
      label: item?.label ?? row.listingId,
      sub: item?.sub ?? null,
      mods: item?.mods ?? [],
      index,
    };
  });

/** The triage groups in order, default Need action. */
export const GROUPS = [
  { key: 'need', label: 'Need action', tip: 'overpriced or underpriced: the ask should move' },
  { key: 'priced', label: 'Priced', tip: "the ask is from the price up to the band's high" },
  { key: 'thin', label: 'Thin', tip: 'too few comparables for a verdict' },
  { key: 'unsold', label: 'Unsold', tip: 'listed long with no sale' },
  {
    key: 'silent',
    label: 'No verdict',
    tip: 'not priced yet, refused by the price check or the ask is unreadable',
  },
  { key: 'sold', label: 'Sold', tip: 'sold, not yet gone from the shop' },
  { key: 'all', label: 'All', tip: 'every listing' },
] as const;

export type GroupKey = (typeof GROUPS)[number]['key'];

export const DEFAULT_GROUP: GroupKey = 'need';

const GROUP_OF_ACTION = {
  overpriced: 'need',
  underpriced: 'need',
  ok: 'priced',
  thin: 'thin',
  unsold: 'unsold',
  silent: 'silent',
} as const satisfies Record<MyMarketRow['verdict']['action'], GroupKey>;

/** A sold row is in Sold whatever its verdict. */
export const groupOf = (r: MarketRow): Exclude<GroupKey, 'all'> =>
  r.row.sold === null ? GROUP_OF_ACTION[r.row.verdict.action] : 'sold';

export const inGroup = (r: MarketRow, key: GroupKey): boolean =>
  key === 'all' || groupOf(r) === key;

export const groupCounts = (rows: readonly MarketRow[]): Readonly<Record<GroupKey, number>> => {
  const counts: Record<GroupKey, number> = {
    need: 0,
    priced: 0,
    thin: 0,
    unsold: 0,
    silent: 0,
    sold: 0,
    all: rows.length,
  };
  for (const r of rows) {
    counts[groupOf(r)] += 1;
  }
  return counts;
};

/** The group on screen: the user's pick, else the first non-empty group, else Need action. */
export const shownGroup = (
  counts: Readonly<Record<GroupKey, number>>,
  picked: GroupKey | null,
): GroupKey => picked ?? GROUPS.find((g) => counts[g.key] > 0)?.key ?? DEFAULT_GROUP;

/** One decimal under 10, an integer from 10, never under 0.1. */
export const roundAsk = (amount: number): number =>
  Math.max(0.1, amount >= 10 ? Math.round(amount) : Math.round(amount * 10) / 10);

const cell = (text: string, more: Partial<Omit<Cell, 'text'>> = {}): Cell => ({
  text,
  ink: null,
  tip: null,
  copy: null,
  ...more,
});

// The colours of Change: an overpriced ask goes down, an underpriced one up.
const VERDICT_BADGE = { ok: 'muted', overpriced: 'danger', underpriced: 'pos' } as const;

// A rounded ask with its unit, digits grouped; a copy button writes it bare.
const askText = (amount: number, currency: string | null): string =>
  `${numberText(amount, 1)} ${shortUnit(currency ?? '')}`.trim();

export const verdictCell = (r: MarketRow): VerdictCell => {
  const { sold, verdict, comparablesN } = r.row;
  if (sold !== null) {
    return {
      ...cell(`sold ${priceAmount(sold.amount)} ${shortUnit(sold.currency)}`),
      tip: fmtDateTime(sold.at),
      badge: 'muted',
    };
  }
  const { action } = verdict;
  if (action === 'ok' || action === 'overpriced' || action === 'underpriced') {
    const tip = `${countText(comparablesN ?? 0)} comparables`;
    return { ...cell(action), tip, badge: VERDICT_BADGE[action] };
  }
  return { ...cell(verdict.reason), tip: verdict.reason, badge: null };
};

// What a price check found, in words; a good one needs none.
const CHECK_TEXT = {
  ok: null,
  insufficient_data: 'no price from the asks found',
  'no-market': 'no market found for it',
} as const satisfies Record<NonNullable<MyMarketRow['status']>, string | null>;

/** What the item likely sells at, and under it the band with no currency of its own; a band of that one amount is not said again. */
export type PriceCell = Cell & { readonly band: string | null };

const spanOf = (low: number, high: number): string =>
  low === high ? numberText(low, 1) : `${numberText(low, 1)}–${numberText(high, 1)}`;

/** The band over the price, in the panel's words. */
const waitText = (
  { low, high }: { readonly low: number; readonly high: number },
  currency: string | null,
): string => {
  const upTo = low === high ? '' : `, up to ${numberText(high, 1)}`;
  return `${askText(low, currency)} if you can wait${upTo}`;
};

/** The price and the band rounded as the target is; the tip says what the band's low is over the price, then the pricing state. */
export const priceCell = (r: MarketRow, nowMs: number): PriceCell => {
  const { band, priced, status, checkTs, deferredUntil } = r.row;
  const text = band === null ? MISSING : askText(roundAsk(band.price), band.currency);
  const { price, low, high } = {
    price: roundAsk(band?.price ?? 0),
    low: roundAsk(band?.low ?? 0),
    high: roundAsk(band?.high ?? 0),
  };
  if (priced === 'never') {
    return { ...cell(text, { tip: 'not priced yet' }), band: null };
  }
  const lines = [
    low > price ? waitText({ low, high }, band?.currency ?? null) : null,
    status === null ? null : CHECK_TEXT[status],
    checkTs === null ? null : `checked ${fmtDateTime(checkTs)}`,
    deferredUntil !== null && deferredUntil > nowMs
      ? `next try after ${fmtDateTime(deferredUntil)}`
      : null,
  ].filter((line) => line !== null);
  return {
    ...cell(text, { tip: lines.length === 0 ? 'no check time known' : lines.join('\n') }),
    band: price === high ? null : spanOf(low, high),
  };
};

export const listedCell = (r: MarketRow, nowMs: number): Cell =>
  hasTime(r.row.firstSeenMs)
    ? cell(fmtAgo(r.row.firstSeenMs, nowMs), { tip: fmtDateTime(r.row.firstSeenMs), ink: 'dim' })
    : cell(MISSING, { ink: 'dim' });

export const askCell = (r: MarketRow): Cell =>
  r.row.ask === null || r.row.ask.amount === null
    ? cell(MISSING)
    : cell(`${priceAmount(r.row.ask.amount)} ${shortUnit(r.row.ask.currency ?? '')}`.trim());

export const targetCell = (r: MarketRow): Cell => {
  const { target } = r.row.verdict;
  if (target === null) {
    return cell(MISSING);
  }
  const shown = roundAsk(target.amount);
  return cell(askText(shown, target.currency), { copy: String(shown) });
};

// The rounded target minus the ask, in one currency only.
const changeOf = (r: MarketRow): number | null => {
  const { target } = r.row.verdict;
  const { ask } = r.row;
  if (target === null || ask === null || ask.amount === null || ask.currency !== target.currency) {
    return null;
  }
  return Math.round((roundAsk(target.amount) - ask.amount) * 100) / 100;
};

export const changeCell = (r: MarketRow): Cell => {
  const change = changeOf(r);
  if (change === null) {
    return cell(MISSING);
  }
  let ink: Ink = null;
  if (change !== 0) {
    ink = change < 0 ? 'neg' : 'pos';
  }
  const text = `${numberText(change, 2)} ${shortUnit(r.row.ask?.currency ?? '')}`.trim();
  return cell(change > 0 ? `+${text}` : text, { ink });
};

// The cut's amount: shown only on a row that is neither underpriced nor sold.
const cutShown = (r: MarketRow): boolean =>
  r.row.sold === null && r.row.verdict.action !== 'underpriced';

export const cutCell = (r: MarketRow): CutCell => {
  if (!cutShown(r)) {
    return { ...cell(''), lead: null };
  }
  const { nextCut, ask } = r.row;
  if (nextCut === null) {
    return { ...cell(MISSING, { tip: CUT_TIP }), lead: null };
  }
  const amount = roundAsk(nextCut.target);
  return {
    ...cell(askText(amount, ask?.currency ?? null), {
      ink: nextCut.due ? 'warn' : 'dim',
      copy: String(amount),
    }),
    lead: nextCut.due ? 'due' : `in ${countText(nextCut.dueInHours)} h`,
  };
};

const RANK: Readonly<Record<string, number>> = { exalted: 1, chaos: 2, divine: 3 } as const;

/** The money key: rank(currency) * 1e9 + |amount|, null with no amount. */
export const amountKey = (amount: number | null, currency: string | null): number | null =>
  amount === null ? null : (RANK[currency ?? ''] ?? 0) * 1e9 + Math.abs(amount);

export const SORT_KEYS = [
  'item',
  'ask',
  'price',
  'change',
  'verdict',
  'listed',
  'cut',
  'target',
] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = 'asc' | 'desc';

export const DEFAULT_SORT: { readonly key: SortKey; readonly dir: SortDir } = {
  key: 'change',
  dir: 'desc',
} as const;

type SortValue = number | string | null;

const SORT_VALUE = {
  item: (r) => r.label,
  ask: (r) => amountKey(r.row.ask?.amount ?? null, r.row.ask?.currency ?? null),
  price: (r) => amountKey(r.row.band?.price ?? null, r.row.band?.currency ?? null),
  change: (r) => amountKey(changeOf(r), r.row.ask?.currency ?? null),
  verdict: (r) => verdictCell(r).text,
  listed: (r) => r.row.firstSeenMs,
  cut: (r) =>
    cutShown(r) ? amountKey(r.row.nextCut?.target ?? null, r.row.ask?.currency ?? null) : null,
  target: (r) =>
    amountKey(r.row.verdict.target?.amount ?? null, r.row.verdict.target?.currency ?? null),
} as const satisfies Readonly<Record<SortKey, (r: MarketRow) => SortValue>>;

const ordinal = (a: number | string, b: number | string): number => Number(a > b) - Number(a < b);

/** Stable by the answer's order; a row with no value under every row with one, in both directions. */
export const sortRows = (
  rows: readonly MarketRow[],
  key: SortKey,
  dir: SortDir,
): readonly MarketRow[] => {
  const valueOf = SORT_VALUE[key];
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((r) => ({ r, v: valueOf(r) }))
    .sort((a, b) => {
      const order =
        a.v === null || b.v === null
          ? Number(a.v === null) - Number(b.v === null)
          : sign * ordinal(a.v, b.v);
      return order === 0 ? a.r.index - b.r.index : order;
    })
    .map(({ r }) => r);
};

/** Case-insensitive on label or type line; an empty needle keeps every row. */
export const filterRows = (rows: readonly MarketRow[], needle: string): readonly MarketRow[] => {
  const n = needle.trim().toLowerCase();
  return n === ''
    ? rows
    : rows.filter(
        (r) => r.label.toLowerCase().includes(n) || (r.sub ?? '').toLowerCase().includes(n),
      );
};
