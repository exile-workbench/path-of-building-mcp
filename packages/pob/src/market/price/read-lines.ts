// Which lines of an item the trade site can be asked for (S42 R35): the filters door reads them, and each line a price will not count is named.
import {
  AGENT_ITEM_KINDS,
  AGENT_PSEUDO_TAG,
  type AgentItemFiltersAnswer,
  type AgentItemFiltersRequest,
  type AgentItemKind,
  type Game,
} from '@exile-workbench/contracts';
import type { EquippedItem, ItemLine } from '../../engine/protocol.ts';
import type { MarketCaller, MarketPort, MarketRefusal } from '../port.ts';
import type { NotSearchedLine } from '../types.ts';
import type { Called } from './names.ts';

/** PoB's words for a rarity, in the door's. */
const RARITIES = {
  NORMAL: 'normal',
  MAGIC: 'magic',
  RARE: 'rare',
  UNIQUE: 'unique',
  RELIC: 'unique',
} as const satisfies Readonly<Record<string, AgentItemFiltersRequest['rarity']>>;

export const rarityOf = ({ rarity }: EquippedItem): AgentItemFiltersRequest['rarity'] | undefined =>
  Object.entries(RARITIES).find(([word]) => word === rarity)?.[1];

export const isUnique = (item: EquippedItem): boolean => rarityOf(item) === 'unique';

/** The door's kind of a line. Null for a list of PoB the site has no filters for, such as `buff`. */
export const kindOf = ({ marks, section }: ItemLine, game: Game): AgentItemKind | null =>
  AGENT_ITEM_KINDS[game].find((kind) => marks.some((mark) => mark === kind)) ??
  AGENT_ITEM_KINDS[game].find((kind) => kind === section) ??
  null;

type KindLine = { readonly text: string; readonly kind: AgentItemKind | null };

const modsOf = (lines: readonly KindLine[]): AgentItemFiltersRequest['mods'] =>
  Object.fromEntries(
    [...Map.groupBy(lines, ({ kind }) => kind)].flatMap(([kind, same]) =>
      kind === null ? [] : [[kind, same.map(({ text }) => [text])] as const],
    ),
  );

/** Lines as PoB holds them, in the door's lists. One the door has no list for is left out. */
export const modsOfLines = (
  lines: readonly ItemLine[],
  game: Game,
): AgentItemFiltersRequest['mods'] =>
  modsOf(lines.map((line) => ({ text: line.text, kind: kindOf(line, game) })));

export type LinesRead = {
  readonly ok: true;
  /** No filter holds them, and the text form refuses an item with one, so the copy leaves them out. */
  readonly unmapped: readonly NotSearchedLine[];
  /** The price check sends nothing of them. They stay in the copy. A line it counts in a total is not among them. */
  readonly unsent: readonly NotSearchedLine[];
  /** False when it has lines and none of them can be searched for. */
  readonly searchable: boolean;
  /** Its copy has a modifier. The text form refuses one with none, but for a normal item. */
  readonly hasModifier: boolean;
};

const refusalOf = (
  { text, kind }: KindLine,
  { unmapped }: AgentItemFiltersAnswer,
): AgentItemFiltersAnswer['unmapped'][number] | undefined =>
  unmapped.find((gone) => gone.line === text && gone.kind === kind);

/** A copy writes these as bare lines, and only a modifier has a header. */
const BARE_KINDS = ['enchant', 'rune'] as const satisfies readonly AgentItemKind[];
/** So does PoE2 a granted skill, whatever kind it has. */
const GRANTS_SKILL = 'Grants Skill: ';

const isModifier = ({ text, kind }: KindLine): boolean =>
  kind !== null && !BARE_KINDS.some((bare) => bare === kind) && !text.startsWith(GRANTS_SKILL);

/** The stats the price check sends. */
const sentStats = ({ stats }: AgentItemFiltersAnswer): AgentItemFiltersAnswer['stats'] =>
  stats.filter(({ hidden }) => hidden === undefined);

type Sorted = { readonly unmapped: readonly KindLine[]; readonly unsent: readonly KindLine[] };

const sortedLines = (lines: readonly KindLine[], answer: AgentItemFiltersAnswer): Sorted => {
  const isOut = (line: KindLine): boolean => {
    const refused = refusalOf(line, answer);
    // `not-searched` alone is no refusal: the copy can hold the line, and a total may count it.
    return line.kind === null || (refused !== undefined && refused.reason !== 'not-searched');
  };
  // The copy leaves a line out by its text, so a second line that reads the same goes with it.
  const gone = new Set(lines.filter(isOut).map(({ text }) => text));
  const sent = new Set(sentStats(answer).flatMap((stat) => stat.lines));
  return {
    unmapped: lines.filter(({ text }) => gone.has(text)),
    unsent: lines.filter(({ text }) => !gone.has(text) && !sent.has(text)),
  };
};

type Ask = (lines: readonly KindLine[]) => Promise<AgentItemFiltersAnswer | MarketRefusal>;

const filtersText = (answer: AgentItemFiltersAnswer | MarketRefusal): string =>
  JSON.stringify(answer.ok ? sentStats(answer).map(({ filters, roll }) => [filters, roll]) : []);

/**
 * The unsent lines that no total counts. The door does not say which a total counts, so it is asked for the item without
 * each: what it sends is then another number. The door reads tables alone, no search is paid.
 */
const notCounted = async (
  { unsent }: Sorted,
  {
    lines,
    answer,
    ask,
  }: {
    readonly lines: readonly KindLine[];
    readonly answer: AgentItemFiltersAnswer;
    readonly ask: Ask;
  },
): Promise<readonly KindLine[]> => {
  if (!sentStats(answer).some(({ tag }) => tag === AGENT_PSEUDO_TAG)) {
    return unsent;
  }
  const whole = filtersText(answer);
  const idle = unsent.map(async (line) => {
    const without = await ask(lines.filter((other) => other !== line));
    return filtersText(without) === whole ? [line] : [];
  });
  return (await Promise.all(idle)).flat();
};

// PoB names its own lists (`scourge`, `class`): the site's nearest word for such a line is an explicit one.
const named = ({ text, kind }: KindLine, reason: NotSearchedLine['reason']): NotSearchedLine => ({
  line: text,
  kind: kind ?? 'explicit',
  ...(reason === undefined ? {} : { reason }),
});

type LinesAsk = {
  readonly item: EquippedItem;
  /** The daemon's own words for the item's name and base. */
  readonly name: Called;
  readonly base: Called;
};

type LinesDeps = {
  readonly port: Pick<MarketPort, 'itemFilters'>;
  readonly caller: MarketCaller;
};

export const readLines = async (
  { item, name, base }: LinesAsk,
  { port, caller }: LinesDeps,
  signal: AbortSignal,
): Promise<LinesRead | MarketRefusal> => {
  const rarity = rarityOf(item);
  if (rarity === undefined) {
    const text = `PoB calls the rarity of this item "${item.rarity}", and no door knows that word`;
    const spend = { searches: 0, fetches: 0 };
    return { ok: false, kind: 'other', text, retryAfterS: null, spend };
  }
  const ask: Ask = async (asked) =>
    asked.every(({ kind }) => kind === null)
      ? { ok: true, stats: [], unmapped: [] }
      : port.itemFilters(
          {
            ...caller,
            rarity,
            ...(name.name === '' ? {} : { name: name.name }),
            baseType: base.name,
            // The price check sends the constant rolls of a corrupted unique.
            ...(item.states.includes('corrupted') ? { corrupted: true } : {}),
            mods: modsOf(asked),
          },
          signal,
        );
  const lines = item.lines
    // PoB keeps a blank line an item text had.
    .filter(({ text }) => text.trim() !== '')
    .map((line) => ({ text: line.text, kind: kindOf(line, caller.game) }));
  const answer = await ask(lines);
  if (!answer.ok) {
    return answer;
  }
  const sorted = sortedLines(lines, answer);
  const { unmapped } = sorted;
  const unsent = await notCounted(sorted, { lines, answer, ask });
  const idle = unsent.filter((line) => refusalOf(line, answer) !== undefined);
  return {
    ok: true,
    unmapped: unmapped.map((line) => {
      const why = refusalOf(line, answer);
      return named(line, why === undefined ? 'not-searched' : why.reason);
    }),
    unsent: unsent.map((line) => named(line, 'not-searched')),
    searchable: lines.length === 0 || unmapped.length + idle.length < lines.length,
    hasModifier: lines.some((line) => isModifier(line) && !unmapped.includes(line)),
  };
};
