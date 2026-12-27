// One slot over the fake market for the tests of the uniques and the looks: its plan, the asker, and the real `measure` over an engine that knows what each item is worth. Test code only.
import { fakeClock, type FakeClock } from '@exile-workbench/config/testing';
import {
  DivineSchema,
  LeagueIdSchema,
  type AgentSearchAnswer,
  type Result,
} from '@exile-workbench/contracts';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { isHisSlot } from '../answers/squire.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import type { Change, EquippedItem, Measurement } from '../engine/protocol.ts';
import { createMeasure } from '../measure/measure.ts';
import { NO_NOTES } from '../measure/measure.testkit.ts';
import type { RowParts } from '../measure/row.ts';
import { createSlotSearch, searchSlot } from './looks.ts';
import { fakeMarket, madeSearch, recordedRates, type FakeMarket } from './market.testkit.ts';
import type { PlanRefusal } from './plan/query.ts';
import type { SearchAsk } from './port.ts';
import type { ReadItem, SlotLooks, SlotSearchParts } from './slot-looks.ts';
import {
  SPEND_LIMITS,
  type Cap,
  type KnownPrice,
  type SlotPlan,
  type SpendLimit,
} from './types.ts';
import type { BestUniques, MeasureRows } from './uniques.ts';
import type { MeasureBuild } from './upgrade-types.ts';
import { createAsker, type Asker } from './waits.ts';

export const CALLER = {
  purpose: 'pob upgrades Ring 1',
  build: 'b0123456789ab',
  game: 'poe2',
} as const;

export const capAt = (divine: number): Cap => ({
  divine: DivineSchema.parse(divine),
  site: { amount: divine * 100, currency: 'exalted' },
});

/** A ring with one weighted line, a floor of 10, a need and a cap of 5 divine. */
export const ringPlan = (more: Partial<SlotPlan> = {}): SlotPlan => ({
  row: {
    ...{ game: 'poe2', slot: 'Ring 1', types: ['Ring'] },
    ...{ category: 'accessory.ring', queryModsKey: 'Ring' },
  },
  weights: {
    complete: true,
    base: 'Gold Ring',
    lines: [
      {
        id: 'explicit.stat_3299347043',
        text: 'life',
        value: 10,
        gain: 1,
        understood: true,
        weight: 0.1,
      },
    ],
    unweighed: [],
    ids: ['explicit.stat_3299347043'],
  },
  floor: 10,
  needs: [{ kind: 'resistance', element: 'fire', min: 20 }],
  must: [],
  limits: { kind: 'level-and-attributes', level: 80, str: 50, dex: 50, int: 50 },
  cap: capAt(5),
  ...more,
});

const NO_PARTS: RowParts = {
  ...{ losses: [], gains: [], moved: [], wearable: null, carried: [], leftBehind: [], notRead: [] },
  ...{ zero: null, assumed: [] },
} as const;

const NOTES = NO_NOTES;

/** What an item does to the build. */
export type Worth = {
  /** The gain in damage: 0.1 = 10 % more, which is its score too. */
  readonly gain: number;
  /** The gain of the character's own hit pool. */
  readonly pool?: number;
  readonly parts?: Partial<RowParts>;
};

const changeOf = (change: Change): string => {
  if (change.kind === 'empty') {
    return `empty ${change.slot}`;
  }
  return change.kind === 'item' ? [change.text, ...change.carry].join(' + ') : change.kind;
};

/** Several items at once stand with ` & ` between them. */
const textOf = (changes: readonly Change[]): string =>
  changes.length === 0 ? 'control' : changes.map(changeOf).join(' & ');

type FakeEngine = {
  /** The same with the build, its base and the guide: what `upgrades` measures with. */
  readonly measureBuild: MeasureBuild;
  readonly measure: MeasureRows;
  /** The items that reached an engine, in their order. */
  readonly asked: () => readonly string[];
  /** Keeps every answer but the control's until the test lets go. */
  readonly hold: () => { readonly letGo: () => void };
};

const POOL = 'TotalEHP';
const DAMAGE = { own: 'CombinedDPS', his: 'Squire.CombinedDPS' } as const;

/** A build with these items. One with something on the Squire has him, and he deals 20 times the damage of the character. `squire` is for one that gives him nothing. */
export const wearing = (items: readonly EquippedItem[], squire?: SquireFacts): Measurement => {
  const { outputs, facts } = corpusState('p2-flameblast');
  if (!items.some(({ slot }) => isHisSlot(slot))) {
    return { outputs, facts: { ...facts, items, ...(squire === undefined ? {} : { squire }) } };
  }
  const his = {
    ...{ [DAMAGE.his]: 20 * Number(outputs.get(DAMAGE.own)), 'Squire.TotalDPS': 1000 },
    'Squire.CombinedAvg': 1000,
    ...{ 'Squire.TotalEHP': 5000, 'Squire.Str': 610, 'Squire.Dex': 88, 'Squire.Int': 96 },
  };
  return {
    outputs: new Map([...outputs, ...Object.entries(his)]),
    facts: { ...facts, items, squire: HIS_FACTS },
  };
};

/** An engine that knows each item by its text. The control row never waits for `hold`. */
const engine = (worth: (text: string) => Worth, base: Measurement): FakeEngine => {
  const dealt = base.outputs.has(DAMAGE.his) ? DAMAGE.his : DAMAGE.own;
  const damage = Number(base.outputs.get(dealt));
  const asked: string[] = [];
  let gate: PromiseWithResolvers<undefined> | null = null;
  const measure = createMeasure({
    ask: async (_, { changes }, { signal }) => {
      const isControl = changes.length === 0;
      const text = textOf(changes);
      if (!isControl) {
        asked.push(text);
        const gone = Promise.withResolvers<undefined>();
        signal.addEventListener('abort', () => {
          gone.resolve(undefined);
        });
        await Promise.race([gate?.promise, gone.promise]);
      }
      signal.throwIfAborted();
      const { gain, pool = 0 } = isControl ? { gain: 0 } : worth(text);
      const after: Measurement = {
        outputs: new Map([
          ...base.outputs,
          [dealt, damage * (1 + gain)],
          ...(pool === 0 ? [] : [[POOL, Number(base.outputs.get(POOL)) * (1 + pool)] as const]),
        ]),
        facts: base.facts,
      };
      return { ok: true, value: { base, after, notes: NOTES } };
    },
    differing: () => [],
    prepare: (_, changes) => ({ changes, assumed: [] }),
    describe: (_, { changes }) => ({ ...NO_PARTS, ...worth(textOf(changes)).parts }),
  });
  const rows: MeasureRows = async (candidates, signal) =>
    measure({ build: buildOf('poe2'), options: [], candidates, signal });
  return {
    measure: rows,
    measureBuild: async (ask) => measure({ ...ask, options: [] }),
    asked: () => [...asked],
    hold: () => {
      const held = Promise.withResolvers<undefined>();
      gate = held;
      return {
        letGo: () => {
          gate = null;
          held.resolve(undefined);
        },
      };
    },
  };
};

export type SlotWorld = {
  readonly market: FakeMarket;
  readonly time: FakeClock;
  readonly asker: Asker;
  readonly engine: FakeEngine;
  readonly run: AbortController;
};

/** A market, its asker under the limits of a slot, an engine and a run. */
export const slotWorld = (
  worth: (text: string) => Worth = () => ({ gain: 0 }),
  limits: SpendLimit = SPEND_LIMITS.slot,
  build: Measurement = wearing([]),
): SlotWorld => {
  const market = fakeMarket();
  const time = fakeClock();
  const asker = createAsker({
    port: market.port,
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    limits,
    rates: recordedRates('poe2'),
    report: () => undefined,
  });
  return {
    market,
    time,
    asker,
    engine: engine(worth, build),
    run: new AbortController(),
  };
};

type PageParts = {
  readonly total?: number;
  readonly offset?: number;
  readonly divine?: number;
  /** The listings' ids. By default ten of the query's own. */
  readonly ids?: readonly string[];
  /** What the site writes on the first listings, one each. */
  readonly sums?: readonly number[];
  /** PoE2 writes a mod line as an object with its `description` (`vendor/pob2/src/Classes/TradeQueryRequests.lua:449-450`). */
  readonly sumAs?: 'text' | 'line';
};

export const idsOf = (queryId: string, offset = 0, count = 10): readonly string[] =>
  Array.from({ length: count }, (_, i) => `${queryId}x${String(offset + i)}`);

export const page = (queryId: string, parts: PageParts = {}): AgentSearchAnswer => {
  const { total = 30, offset = 0, divine = 1, sums = [], sumAs = 'text' } = parts;
  const { ids = idsOf(queryId, offset, Math.min(10, Math.max(0, total - offset))) } = parts;
  const answer = madeSearch({
    ...{ game: 'poe2', queryId, total, offset },
    listings: ids.map((id) => ({ id, amount: divine, currency: 'divine', divine })),
  });
  const pseudoOf = (sum: number | undefined): readonly unknown[] => {
    const text = `Sum: ${String(sum)}`;
    return sum === undefined ? [] : [sumAs === 'text' ? text : { description: text }];
  };
  return {
    ...answer,
    listings: answer.listings.map((listing, i) => ({
      ...listing,
      item: { ...listing.item, pseudoMods: pseudoOf(sums[i]) },
    })),
  };
};

const NO_UNIQUES: BestUniques = {
  ...{ best: [], measured: [], pricesRefused: null },
  ...{ carriers: 0, onNone: [], byLines: [] },
  counts: { offered: 0, refused: 0, noPrice: 0, aboveCap: 0, beatWorn: 0 },
} as const;

/** Two uniques to look up, by name. */
export const twoUniques = async (world: SlotWorld): Promise<BestUniques> => {
  const price: KnownPrice = {
    ...{ kind: 'priced', divine: DivineSchema.parse(1), atMs: 0, notSearched: [], warnings: [] },
    ...{ small: { amount: 100, currency: 'exalted' }, certainty: { kind: 'sure' } },
    source: { kind: 'poe.ninja', listings: 5, soldOn: 'trade-site' },
    league: LeagueIdSchema.parse('Standard'),
  };
  const answer = await world.engine.measure(
    [{ name: 'measured', changes: [], marks: [] }],
    new AbortController().signal,
  );
  const row = answer.ok ? answer.value.rows[0] : undefined;
  if (row === undefined) {
    throw new Error('no row');
  }
  const best = ['First', 'Second'].map((name) => ({ name, base: 'Gold Ring', price, row }));
  return { ...NO_UNIQUES, best };
};

const readable = async ({ id }: { readonly id: string }): Promise<ReadItem> =>
  Promise.resolve({ text: id, fits: true });

export const partsOf = (
  world: SlotWorld,
  more: Partial<SlotSearchParts> = {},
): SlotSearchParts => ({
  ...{ plan: ringPlan(), worn: [], caller: CALLER, asker: world.asker, read: readable, top: 5 },
  measure: world.engine.measure,
  uniques: async () => Promise.resolve({ ok: true, value: NO_UNIQUES }),
  onlyUniques: false,
  signal: world.run.signal,
  report: () => undefined,
  ...more,
});

/** One slot whole, in the order of its spend. It answers what was ready when the run ends, and throws only on a bug. */
export const lookAtSlot = async (
  parts: SlotSearchParts,
): Promise<Result<SlotLooks, PlanRefusal>> => {
  const search = createSlotSearch(parts);
  if (!search.ok) {
    return search;
  }
  await searchSlot(search.value);
  return { ok: true, value: search.value.result() };
};

export const looked = async (parts: SlotSearchParts): Promise<SlotLooks> => {
  const answer = await lookAtSlot(parts);
  if (!answer.ok) {
    throw new Error(answer.error.reason);
  }
  return answer.value;
};

/** Every call in short: the look by its sort, name, floor, needs and cap, and the page. */
const shortly = ({ query: { query, sort }, offset = 0 }: SearchAsk): string => {
  const said = JSON.stringify(query);
  const floor = /"type":"weight","value":\{"min":([\d.]+)\}/.exec(said)?.[1];
  return [
    /"name":"(\w+)"/.exec(said)?.[1] ??
      (said.includes('"unique"') ? 'uniques' : null) ??
      (JSON.stringify(sort).includes('price') ? 'price' : 'sum'),
    ...(floor === undefined ? [] : [`floor ${floor}`]),
    ...(said.includes('fire_resistance') ? ['needs'] : []),
    ...(said.includes('"price"') ? ['cap'] : []),
    `at ${String(offset)}`,
  ].join(' ');
};
export const callsOf = ({ market }: SlotWorld): readonly string[] =>
  market.search.asked().map(shortly);

export const rowIds = ({ rows }: SlotLooks): readonly string[] =>
  rows.map(({ listing }) => listing.id);

/** Later listings gain more, so every page puts rows among the best and no look ends early. */
export const rising = (): SlotWorld => {
  let nth = 0;
  return slotWorld(() => {
    nth += 1;
    return { gain: nth / 1000 };
  });
};
