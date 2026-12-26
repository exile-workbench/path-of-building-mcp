// Test kit of `upgrades` on a real PoB: a market that finds items of recorded listings, and what `try` and `change` say of each printed row. Test code only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadScaledMs, readFixture } from '@exile-workbench/config/testing';
import {
  parseJson,
  type AgentItemFiltersAnswer,
  type AgentSearchAnswer,
  type Game,
} from '@exile-workbench/contracts';
import { beforeAll } from 'vitest';
import { z } from 'zod';
import type { MarketBench } from '../src/commands/market.testkit.ts';
import { madeSearch } from '../src/market/market.testkit.ts';
import type { ItemFiltersAsk, SearchAsk } from '../src/market/port.ts';
import { RowSchema, type MeasuredRow } from '../src/measure/row.ts';
import { fileOf } from './corpus.testkit.ts';
import { pobDir, rawOf, withPob, wrongOutputs, type Opened } from './pob.testkit.ts';

const ItemSchema = z.record(z.string(), z.unknown());
type Item = z.infer<typeof ItemSchema>;
const ListingSchema = z.object({ item: ItemSchema });

const recorded = <T>(path: string, schema: z.ZodType<T>): T => {
  const text = readFixture(`packages/game-data/test/fixtures/${path}`);
  const read = parseJson(text, schema, path);
  if (!read.ok) {
    throw new Error(`${path} has another shape`);
  }
  return read.value;
};
const itemIn = (game: Game, file: string): Item =>
  recorded(`${game}/listings/${file}.fetch.json`, ListingSchema).item;

/** Two are enough for an order. */
const ringsOf = (game: Game): readonly Item[] =>
  game === 'poe2'
    ? recorded('poe2/listings-ring-resistances.json', z.array(ListingSchema))
        .slice(0, 2)
        .map(({ item }) => item)
    : ['essence-tier-zero', 'synthesised'].map((file) => itemIn('poe1', file));

const PLACES = {
  poe1: {
    corpus: 'p1-vortex',
    gloves: 'Fingerless Silk Gloves',
    amulet: 'veiled',
    sockets: [
      { group: 0, attr: 'I', sColour: 'B' },
      { group: 0, attr: 'D', sColour: 'G' },
    ],
  },
  poe2: {
    corpus: 'p2-flameblast',
    gloves: 'Vaal Gloves',
    amulet: 'hypnotic-clasp-solar-amulet',
    // The worn pair has two equal runes.
    sockets: [{ group: 0, type: 'rune' }],
  },
} as const satisfies Readonly<Record<Game, object>>;

/** No rare glove was recorded: a recorded ring's explicit lines on the base of the worn gloves, with empty sockets. */
const asGloves = (ring: Item, game: Game): Item => {
  const { gloves, sockets } = PLACES[game];
  return {
    ...Object.fromEntries(Object.entries(ring).filter(([member]) => member !== 'implicitMods')),
    ...{ typeLine: gloves, baseType: gloves, sockets },
  };
};

/** What the site finds, by its category. */
const foundItems = (game: Game): ReadonlyMap<string, readonly Item[]> =>
  new Map([
    ['accessory.ring', ringsOf(game)],
    ['armour.gloves', ringsOf(game).map((ring) => asGloves(ring, game))],
    ['accessory.amulet', [itemIn(game, PLACES[game].amulet)]],
  ]);

const CategorySchema = z.object({ option: z.string() });

/** The site's category in a query, whose shape `query.test.ts` holds. */
const categoryIn = ({ query }: SearchAsk): string => {
  const told = /"category":(\{[^}]*\})/u.exec(JSON.stringify(query))?.[1] ?? '{}';
  const read = parseJson(told, CategorySchema, 'a category');
  return read.ok ? read.value.option : 'none';
};

const searchAnswer = (
  ask: SearchAsk,
  found: ReadonlyMap<string, readonly Item[]>,
): AgentSearchAnswer => {
  const category = categoryIn(ask);
  const items = found.get(category) ?? [];
  const queryId = category.replaceAll(/[^a-z]/gu, '');
  const answer = madeSearch({
    ...{ game: ask.game, queryId, total: items.length },
    listings: items.map((_, i) => ({
      ...{ id: `${queryId}${String(i)}`, amount: i + 1, currency: 'divine', divine: i + 1 },
    })),
  });
  return {
    ...answer,
    listings: answer.listings.map((listing, i) => ({ ...listing, item: items[i] ?? {} })),
  };
};

/** The site's id of a line by its kind and its text without numbers, off PoB's dump. */
const siteLines = (game: Game): ReadonlyMap<string, string> => {
  const dump = readFileSync(join(pobDir(game), 'src/Data/TradeSiteStats.lua'), 'utf8');
  return new Map(
    [...dump.matchAll(/\["id"\] = "([^"]+)",\s*\["text"\] = "([^"]*)"/gu)].map(
      ([, id = '', text = '']) => [`${id.split('.', 1)[0] ?? ''} ${text}`, id],
    ),
  );
};

const KINDS = [
  ...(['implicit', 'explicit', 'enchant', 'crafted'] as const),
  ...(['fractured', 'rune', 'desecrated', 'mutated'] as const),
] as const;
const NUMBER = /[+-]?\d+(?:\.\d+)?/gu;

/** The filters door in short: a line under the site's id of its own kind with its first number, any other one unmapped. */
const filtersOf = (
  { mods }: ItemFiltersAsk,
  lines: ReadonlyMap<string, string>,
): AgentItemFiltersAnswer => {
  const read = KINDS.flatMap((kind) =>
    (mods[kind] ?? []).flat().map((line) => ({
      ...{ kind, line, id: lines.get(`${kind} ${line.replaceAll(NUMBER, '#')}`) },
      roll: Number(line.match(NUMBER)?.[0] ?? 1),
    })),
  );
  return {
    ok: true,
    stats: read.flatMap(({ kind, line, id, roll }) =>
      id === undefined
        ? []
        : [{ lines: [line], filters: [{ id, value: { min: roll } }], roll, kind, tag: kind }],
    ),
    unmapped: read.flatMap(({ kind, line, id }) => (id === undefined ? [{ kind, line }] : [])),
  };
};

/** The site finds the recorded items of a game from here on, at most `most` of a kind: the engine rebuilds the build for each. */
export const openMarket = (game: Game, { market }: MarketBench, most: number = Infinity): void => {
  const found = new Map([...foundItems(game)].map(([kind, items]) => [kind, items.slice(0, most)]));
  const lines = siteLines(game);
  market.search.standing((ask) => searchAnswer(ask, found));
  market.itemFilters.standing((ask) => filtersOf(ask, lines));
};

const MeasuredSchema = RowSchema.transform((row, ctx): MeasuredRow => {
  if (row.reason === null) {
    return row;
  }
  ctx.addIssue({ code: 'custom', message: row.reason.message });
  return z.NEVER;
});
const PartsSchema = z
  .array(z.object({ kind: z.string(), text: z.string() }))
  .transform((parts) => parts.map(({ kind, text }) => `${kind}: ${text}`));
const UpgradesSchema = z.object({
  rows: z.array(
    z.object({
      handle: z.string(),
      row: MeasuredSchema,
      with_worn_parts: z.union([
        z.object({
          kind: z.literal('measured'),
          row: MeasuredSchema,
          moved: PartsSchema,
          stayed: PartsSchema,
        }),
        z.object({ kind: z.literal('nothing-moves') }),
      ]),
    }),
  ),
});

/** One printed row, with what the other commands say of its handle. */
type Checked = {
  readonly slot: string;
  readonly first: MeasuredRow;
  /** The second column, or the first again where nothing moves. */
  readonly second: MeasuredRow;
  readonly moved: readonly string[];
  readonly stayed: readonly string[];
  readonly tried: MeasuredRow;
  readonly carried: MeasuredRow;
  /** Where the build `change` makes of it has another number than a column. Of the best row of a slot alone. */
  readonly wrong: readonly string[];
};

type Held = { readonly pob: Opened; readonly id: string };

const triedRow = async ({ pob, id }: Held, change: object): Promise<MeasuredRow> => {
  const { data } = await pob.answered('try', { build_id: id, changes: [change] });
  return z.object({ row: MeasuredSchema }).parse(data).row;
};

const wrongIn = async (
  { pob, id }: Held,
  change: object,
  { moved }: MeasuredRow,
): Promise<readonly string[]> => {
  const made = await pob.made('change', { build_id: id, changes: [change] });
  return await wrongOutputs(pob, made, new Map(moved.flatMap(({ name, to }) => rawOf(name, to))));
};

const checkedSlot = async (held: Held, slot: string): Promise<readonly Checked[]> => {
  const { data } = await held.pob.answered('upgrades', { build_id: held.id, slot });
  const checked: Checked[] = [];
  for (const { handle, row: first, with_worn_parts: parts } of UpgradesSchema.parse(data).rows) {
    const bare = { kind: 'item', slot, id: handle };
    const dressed = { ...bare, carry: ['anoint', 'runes'] };
    const second = parts.kind === 'measured' ? parts.row : first;
    checked.push({
      ...{ slot, first, second },
      ...(parts.kind === 'measured'
        ? { moved: parts.moved, stayed: parts.stayed }
        : { moved: [], stayed: [] }),
      tried: await triedRow(held, bare),
      carried: await triedRow(held, dressed),
      wrong:
        checked.length > 0
          ? []
          : [...(await wrongIn(held, bare, first)), ...(await wrongIn(held, dressed, second))],
    });
  }
  return checked;
};

/** The build of a game on an engine that has seen no other one, gone after `use`. */
export const withGame = async <T>(game: Game, use: (held: Held) => Promise<T>): Promise<T> =>
  await withPob(async (pob) => {
    openMarket(game, pob.market);
    return await use({ pob, id: await pob.made('load', { xml: fileOf(PLACES[game].corpus) }) });
  });

const queriesIn = ({ pob }: Held): readonly string[] =>
  pob.market.market.search.asked().map(({ query }) => JSON.stringify(query));

type Seen = {
  readonly rows: readonly Checked[];
  /** The queries of the rings, as their bytes. */
  readonly queries: readonly string[];
  /** Of the same slot on another engine. */
  readonly again: readonly string[];
};

const FIRST = 'Ring 1';

/** A ring, gloves and an amulet searched on one engine, then the ring on another: never two at a time. */
const seenOnMarket = async (game: Game): Promise<Seen> => {
  const seen = await withGame(game, async (held) => {
    const rings = await checkedSlot(held, FIRST);
    const queries = queriesIn(held);
    const gloves = await checkedSlot(held, 'Gloves');
    return { rows: [...rings, ...gloves, ...(await checkedSlot(held, 'Amulet'))], queries };
  });
  const again = await withGame(game, async (held) => {
    await held.pob.answered('upgrades', { build_id: held.id, slot: FIRST });
    return queriesIn(held);
  });
  return { ...seen, again };
};

/** The market of a game, searched once before the tests of a file. Called at the top of it. */
export const onMarket = (game: Game): (() => Seen) => {
  let seen: Seen | null = null;
  beforeAll(async () => {
    seen = await seenOnMarket(game);
  }, loadScaledMs(120_000));
  return () => {
    if (seen === null) {
      throw new Error('the market was not searched');
    }
    return seen;
  };
};

/**
 * All a row says of its item. Its name is the listing's in one command and the item's in the other, and the first
 * column stands for the second where `carry` was asked and moved nothing.
 */
export const worthOf = (row: MeasuredRow): object => ({
  ...{ ...row, name: '', marks: [] },
  changes: row.changes.map((change) => ({ ...change, carry: [] })),
});
