// The query of a slot's plan: the weighted lines, the needs and the must lines in the trade site's own words.
import type { AgentItemFiltersAnswer, AgentItemStat, Game } from '@exile-workbench/contracts';
import type {
  CompleteWeights,
  FilterGroup,
  LookId,
  MustLine,
  Need,
  QueryFilters,
  SlotPlan,
  TradeQuery,
  UniqueLook,
  WearLimits,
  WeightedLine,
  WeightFilter,
} from '../types.ts';
import { complexityOf, LINE, MAX_COMPLEXITY } from './complexity.ts';

/** The ids of the site's own list of lines (PoB keeps it in `TradeSiteStats.lua`). */
export type SiteStats = Pick<ReadonlySet<string>, 'has'>;

const TOTAL = 'pseudo.pseudo_total_';

/**
 * PoE1: the site's totals a line counts for, by the line's number in its trade id. A line of one total is weighed as that
 * total, one of several is in them already (`vendor/pob1/src/Classes/TradeQueryGenerator.lua:995-1027`). PoE2 has no such table: its
 * totals count runes (pob2 `:1027-1030`).
 */
const TOTALS_POE1 = {
  '3372524247': ['fire_resistance'],
  '4220027924': ['cold_resistance'],
  '1671376347': ['lightning_resistance'],
  '2923486259': ['chaos_resistance'],
  '4080418644': ['strength'],
  '3261801346': ['dexterity'],
  '328541901': ['intelligence'],
  '2901986750': ['fire_resistance', 'cold_resistance', 'lightning_resistance'],
  '2915988346': ['fire_resistance', 'cold_resistance'],
  '3441501978': ['fire_resistance', 'lightning_resistance'],
  '4277795662': ['cold_resistance', 'lightning_resistance'],
  '378817135': ['fire_resistance', 'chaos_resistance'],
  '3393628375': ['cold_resistance', 'chaos_resistance'],
  '3465022881': ['lightning_resistance', 'chaos_resistance'],
  '1379411836': ['strength', 'dexterity', 'intelligence'],
  '538848803': ['strength', 'dexterity'],
  '1535626285': ['strength', 'intelligence'],
  '2543977012': ['strength', 'intelligence'],
  '2300185227': ['dexterity', 'intelligence'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

const totalsOf = (game: Game, id: string): readonly string[] => {
  const totals = new Map<string, readonly string[]>(Object.entries(TOTALS_POE1));
  const number = /\.stat_(\d+)$/.exec(id)?.[1] ?? '';
  return game === 'poe1' ? (totals.get(number) ?? []).map((name) => `${TOTAL}${name}`) : [];
};

type SentLine = Pick<WeightedLine, 'id' | 'gain' | 'weight'>;

const biggestFirst = (a: SentLine, b: SentLine): number =>
  a.gain === b.gain ? Number(a.id > b.id) - Number(a.id < b.id) : b.gain - a.gain;

/** The lines that can be sent, each id once, the biggest gain first. */
const sendable = ({ row, weights }: SlotPlan): readonly SentLine[] => {
  const lines = weights.lines
    .filter(({ gain, weight }) => gain > 0 && Number.isFinite(weight) && weight !== 0)
    .map((line) => ({ ...line, totals: totalsOf(row.game, line.id) }));
  const carried = new Set(lines.flatMap(({ totals }) => (totals.length === 1 ? totals : [])));
  const sent = new Map<string, SentLine>();
  for (const { id, gain, weight, totals } of lines) {
    if (totals.length > 1 && totals.some((total) => carried.has(total))) {
      continue;
    }
    const as = totals.length === 1 ? (totals[0] ?? id) : id;
    const other = sent.get(as);
    sent.set(as, {
      id: as,
      gain: Math.max(gain, other?.gain ?? gain),
      weight: Math.max(weight, other?.weight ?? weight),
    });
  }
  return [...sent.values()].sort(biggestFirst);
};

const reqFilters = (limits: WearLimits): Pick<QueryFilters, 'req_filters'> => {
  switch (limits.kind) {
    case 'later':
      return {};
    // An attribute is judged when the listing is measured: the site drops every item that needs none of it.
    case 'level':
    case 'level-and-attributes':
      return { req_filters: { filters: { lvl: { max: limits.level } } } };
  }
};

const gearFilters = (game: Game, need: Need): Partial<QueryFilters> => {
  switch (need.kind) {
    case 'resistance':
      return {};
    case 'weapon-dps': {
      const dps = { filters: { dps: { min: need.min } } };
      return game === 'poe1' ? { weapon_filters: dps } : { equipment_filters: dps };
    }
    case 'links':
      if (game === 'poe2') {
        throw new Error('a PoE2 item has no links to ask for');
      }
      return { socket_filters: { filters: { links: { min: need.min } } } };
  }
};

type Head = Pick<TradeQuery['query'], 'status' | 'filters'>;

/** What every query carries: instant buyout, no mirrored item, what can be worn, the cap. */
const headOf = (
  { limits, cap }: Pick<SlotPlan, 'limits' | 'cap'>,
  type: QueryFilters['type_filters'],
): Head => ({
  status: { option: 'securable' },
  filters: {
    type_filters: type,
    misc_filters: { filters: { mirrored: { option: 'false' } } },
    ...reqFilters(limits),
    ...(cap === null ? {} : { trade_filters: { filters: { price: { max: cap.site.amount } } } }),
  },
});

const lineGroups = ({ needs, must }: Pick<SlotPlan, 'needs' | 'must'>): readonly FilterGroup[] => {
  const all = [
    ...needs.flatMap((need) =>
      need.kind === 'resistance'
        ? [{ id: `${TOTAL}${need.element}_resistance`, value: { min: need.min } }]
        : [],
    ),
    ...must.flatMap(({ filters }) => (filters.length === 1 ? filters : [])),
  ];
  // The site lists some lines under several ids: any of them is the line.
  const several = must
    .filter(({ filters }) => filters.length > 1)
    .map(({ filters }) => ({ type: 'count', value: { min: 1 }, filters }) as const);
  return [...(all.length === 0 ? [] : [{ type: 'and', filters: all } as const]), ...several];
};

const build = (plan: SlotPlan, weighted: readonly WeightFilter[], sort: TradeQuery['sort']) => {
  const { row, needs, floor } = plan;
  const { status, filters } = headOf(plan, {
    filters: { category: { option: row.category }, rarity: { option: 'nonunique' } },
  });
  return {
    query: {
      status,
      filters: needs.reduce<QueryFilters>(
        (all, need) => ({ ...all, ...gearFilters(row.game, need) }),
        filters,
      ),
      stats: [
        {
          type: 'weight',
          ...(floor === null ? {} : { value: { min: floor } }),
          filters: weighted,
        },
        ...lineGroups(plan),
      ],
    },
    sort,
  } satisfies TradeQuery;
};

const CHEAPEST = { price: 'asc' } as const;

/** The weighted lines of the query: the biggest gains, as many as the site's limit leaves room for. */
const weightFilters = (plan: SlotPlan): readonly WeightFilter[] => {
  const room = Math.floor((MAX_COMPLEXITY - complexityOf(build(plan, [], CHEAPEST))) / LINE);
  return sendable(plan)
    .slice(0, Math.max(0, Math.min(room, plan.maxLines ?? room)))
    .map(({ id, weight }) => ({ id, value: { weight } }));
};

export type PlanRefusal = {
  readonly code: 'slot-not-searchable' | 'bad-arguments';
  readonly reason: string;
};

/** Why no query can be built from a plan, null when one can. Asked before any search. */
export const refusalOf = (plan: SlotPlan): PlanRefusal | null => {
  if (sendable(plan).length === 0) {
    return {
      code: 'slot-not-searchable',
      reason: `no line on a blank ${plan.weights.base} raises the score, so there is nothing to sort ${plan.row.slot} by`,
    };
  }
  return weightFilters(plan).length === 0
    ? {
        code: 'bad-arguments',
        reason: `the must lines alone fill the trade site's limit of ${String(MAX_COMPLEXITY)}: ask for fewer`,
      }
    : null;
};

/** The query of one look over a slot. The uniques have their own, `uniqueQueryOf` and `mustUniqueQueryOf`. */
export const queryOf = (plan: SlotPlan, look: Exclude<LookId, UniqueLook | 'own'>): TradeQuery => {
  const refusal = refusalOf(plan);
  if (refusal !== null) {
    throw new Error(`a plan with no query: ${refusal.reason}`);
  }
  return build(
    plan,
    weightFilters(plan),
    look === 'cheapest' ? CHEAPEST : { 'statgroup.0': 'desc' },
  );
};

type NamedQuery = Extract<TradeQuery, { readonly query: { readonly name: string } }>;

/** A unique by the game's own name and base, the cheapest first. */
export const uniqueQueryOf = (
  plan: Pick<SlotPlan, 'limits' | 'cap'>,
  { name, base }: { readonly name: string; readonly base: string },
): NamedQuery => ({
  query: { ...headOf(plan, { filters: { rarity: { option: 'unique' } } }), name, type: base },
  sort: CHEAPEST,
});

/** The corrupted copies of a unique at any price, the cheapest first. */
export const corruptedQueryOf = (unique: {
  readonly name: string;
  readonly base: string;
}): TradeQuery => {
  const { query, sort } = uniqueQueryOf({ limits: { kind: 'later' }, cap: null }, unique);
  const { misc_filters: misc } = query.filters;
  const corrupted = { filters: { ...misc.filters, corrupted: { option: 'true' } } } as const;
  return {
    query: { ...query, filters: { ...query.filters, misc_filters: corrupted } },
    sort,
  };
};

type MustPlan = Pick<SlotPlan, 'row' | 'must' | 'limits' | 'cap'>;

const mustQueryOf = (
  plan: MustPlan,
  rarity: Pick<QueryFilters['type_filters']['filters'], 'rarity'> = {},
): TradeQuery => ({
  query: {
    ...headOf(plan, { filters: { category: { option: plan.row.category }, ...rarity } }),
    stats: lineGroups({ needs: [], must: plan.must }),
  },
  sort: CHEAPEST,
});

/** Every unique of the slot's kind with the must lines, the cheapest first. A unique owes the slot no needs: its lines are its own. */
export const mustUniqueQueryOf = (plan: MustPlan): TradeQuery =>
  mustQueryOf(plan, { rarity: { option: 'unique' } });

/** Every item of the slot's kind with the must lines, of any rarity and weight and at any price: for a count. */
export const mustAnyQueryOf = (plan: MustPlan): TradeQuery => mustQueryOf({ ...plan, cap: null });

/** A line of the worn item, its runes and its anoint left out. */
export type WornLine = {
  /** The trade ids the site lists the line under. */
  readonly ids: readonly string[];
  readonly value: number;
};

/** The worn item's own sum over the lines this plan's query sends. */
export const wornSum = (plan: SlotPlan, worn: readonly WornLine[]): number => {
  const weights = new Map(weightFilters(plan).map(({ id, value }) => [id, value.weight]));
  const sum = worn.reduce((total, { ids, value }) => {
    // The site finds a crafted, fractured or desecrated line under its explicit id.
    const plain = ids.map((id) => id.replace(/^(?:crafted|fractured|desecrated)\./, 'explicit.'));
    const totals = new Set(plain.flatMap((id) => totalsOf(plan.row.game, id)));
    const own = plain.find((id) => weights.has(id));
    const counted = own === undefined ? [...totals] : [...totals, own];
    return counted.reduce((part, id) => part + value * (weights.get(id) ?? 0), total);
  }, 0);
  // Cut, never rounded up: a floor a hair above the worn item's sum would hide its equals.
  return Math.floor(sum * 1000) / 1000;
};

export const withFloor = (plan: SlotPlan, sum: number): SlotPlan => ({ ...plan, floor: sum });
/** How many weighted lines a query of this plan sends. */
export const linesSent = (plan: SlotPlan): number => weightFilters(plan).length;

/** The half of the lines that gains the most, with the worn item's sum over it as the floor. Null when one line is left. */
export const withHalfTheLines = (plan: SlotPlan, worn: readonly WornLine[]): SlotPlan | null => {
  const sent = linesSent(plan);
  if (sent < 2) {
    return null;
  }
  const half = { ...plan, maxLines: Math.floor(sent / 2) };
  return plan.floor === null ? half : withFloor(half, wornSum(half, worn));
};

export const withoutNeeds = (plan: SlotPlan): SlotPlan => ({ ...plan, needs: [] });
export const withoutCap = (plan: SlotPlan): SlotPlan => ({ ...plan, cap: null });

/** The weights whose ids the site lists, and the lines it does not: those are named, never sent under another id. */
export const knownWeights = (
  weights: CompleteWeights,
  site: SiteStats,
): { readonly weights: CompleteWeights; readonly notSent: readonly WeightedLine[] } => ({
  weights: { ...weights, lines: weights.lines.filter(({ id }) => site.has(id)) },
  notSent: weights.lines.filter(({ id }) => !site.has(id)),
});

export type MustLookup =
  | { readonly ok: true; readonly must: readonly MustLine[] }
  | {
      readonly ok: false;
      readonly code: 'line-not-mapped';
      readonly lines: readonly { readonly line: string; readonly reason: string }[];
    };

// One of these holds for an item that lacks the asked line: another element or attribute fills the sum.
const sumOfOthers = (id: string): boolean =>
  /^pseudo\.pseudo_(?:count_|total_(?:elemental_)?resistance$)/.test(id);
const isTotal = ({ filters }: AgentItemStat): boolean =>
  filters.some(({ id }) => id.startsWith('pseudo.'));

/** The must lines as the filters door mapped them. One line it did not map refuses them all. */
export const mustOf = (
  asked: readonly string[],
  answer: AgentItemFiltersAnswer,
  site: SiteStats,
): MustLookup => {
  const usable = answer.stats
    .map((stat) => ({
      ...stat,
      filters: stat.filters.filter(({ id }) => site.has(id) && !sumOfOthers(id)),
    }))
    .filter(({ filters }) => filters.length > 0);
  // The line's own id before a total of it.
  const inOrder = [...usable.filter((s) => !isTotal(s)), ...usable.filter(isTotal)];
  const chosen = asked.map((line) => ({ line, stat: inOrder.find((s) => s.lines.includes(line)) }));
  const lines = chosen
    .filter(({ stat }) => stat === undefined)
    .map(({ line }) => {
      const ids = answer.stats
        .filter((stat) => stat.lines.includes(line))
        .flatMap(({ filters }) => filters.map(({ id }) => id));
      const unmapped = answer.unmapped.find((entry) => entry.line === line);
      return {
        line,
        reason:
          ids.length > 0
            ? `no filter of the trade site is this line alone, only ${ids.join(', ')}`
            : (unmapped?.reason ?? 'not-searched'),
      };
    });
  if (lines.length > 0) {
    return { ok: false, code: 'line-not-mapped', lines };
  }
  const stats = new Set(chosen.flatMap(({ stat }) => (stat === undefined ? [] : [stat])));
  return {
    ok: true,
    must: [...stats].flatMap(({ lines: texts, filters: [first, ...rest] }) =>
      first === undefined ? [] : [{ text: texts.join(', '), filters: [first, ...rest] }],
    ),
  };
};
