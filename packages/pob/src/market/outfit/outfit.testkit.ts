// The run of `outfit` over the fake market and an engine that knows what each item is worth: a shop by the site's category, and what the answer says. Test code only.
import { DivineSchema, type AgentSearchAnswer, type Result } from '@exile-workbench/contracts';
import type { Refusal } from '../../answers/answer.ts';
import { valueOf } from '../../answers/value.ts';
import type { EquippedItem } from '../../engine/protocol.ts';
import { NO_NUMBERS } from '../../measure/no-numbers.ts';
import type { Loss, Row } from '../../measure/row.ts';
import { madeSearch } from '../market.testkit.ts';
import type { SearchAsk } from '../port.ts';
import { wearing, type Worth } from '../slot.testkit.ts';
import { searchedFor, upgradeWorld, worn, type UpgradeWorld } from '../upgrades.testkit.ts';
import { createOutfit } from './outfit.ts';
import { outfitRows } from './text.ts';
import type { Outfit, OutfitAsk } from './types.ts';

type Made = {
  readonly divine: number;
  readonly gain: number;
  readonly life?: number;
  /** What it does to the character's own hit pool, a share of it. */
  readonly pool?: number;
  /** What its damage is worth in another state of the config, where that is not the same. */
  readonly there?: number;
  /** What it does to the fire resistance, and to the movement speed as a share of it. */
  readonly fire?: number;
  readonly speed?: number;
  /** An immunity it takes away, which has no size. */
  readonly breaks?: string;
};
export type Shop = Readonly<Record<string, Readonly<Record<string, Made>>>>;

/** What the made build has of an output. */
export const nowIn = (name: string): number => Number(wearing([]).outputs.get(name));
type Items<Kind extends string, Id extends string> = Readonly<
  Record<Kind, Readonly<Record<Id, Made>>>
>;

/** By the site's category. The strong gloves gain most and cost life, the lively boots give it back. */
export const SHOP: Items<'armour.gloves', 'strong' | 'plain'> &
  Items<'armour.boots', 'lively' | 'quick'> &
  Items<'accessory.belt', 'fine'> = {
  'armour.gloves': {
    strong: { divine: 1.5, gain: 0.5, life: -100 },
    plain: { divine: 0.5, gain: 0.1 },
  },
  'armour.boots': {
    lively: { divine: 1, gain: 0.05, life: 100 },
    quick: { divine: 1, gain: 0.2 },
  },
  'accessory.belt': { fine: { divine: 0.4, gain: 0.1 } },
} as const satisfies Shop;

export const siteOf =
  (shop: Shop) =>
  (ask: SearchAsk): AgentSearchAnswer => {
    const kind = searchedFor(ask);
    const listings = Object.entries(shop[kind] ?? {}).map(([id, { divine }]) => ({
      ...{ id, amount: divine, currency: 'divine', divine },
    }));
    const queryId = `q${kind.replaceAll(/[^a-z]/gu, '')}`;
    return madeSearch({ game: 'poe2', queryId, total: listings.length, listings });
  };

/** Gains multiply, life adds up. `down` = the life that goes in another state of the config. */
const worthIn = (
  shop: Shop,
  { down, weaker, fire }: Required<Pick<Asked, 'down' | 'weaker'>> & Pick<Asked, 'fire'>,
) => {
  const all = new Map(Object.values(shop).flatMap((items) => Object.entries(items)));
  const now = {
    CombinedDPS: nowIn('CombinedDPS'),
    TotalEHP: nowIn('TotalEHP'),
    Life: nowIn('Life'),
  };
  return (text: string): Worth => {
    const made = text.split(' & ').flatMap((id) => all.get(id) ?? []);
    const life = made.reduce(
      (sum, { life: own = 0 }) => sum + own,
      text.startsWith('config') ? down(text) : 0,
    );
    const losses = [...new Set(made.flatMap(({ breaks = [] }) => breaks))].map((what): Loss => ({
      ...{ breaks: true, kind: 'immunity', what, from: null, to: null },
    }));
    const isThere = text.startsWith('config');
    const gain =
      made.reduce(
        (product, { gain: own, there = own }) => product * (1 + (isThere ? there : own)),
        isThere ? weaker : 1,
      ) - 1;
    const pool = made.reduce((product, { pool: own = 0 }) => product * (1 + own), 1) - 1;
    const moves = { CombinedDPS: gain, TotalEHP: pool, Life: life / now.Life };
    const moved = (['CombinedDPS', 'TotalEHP', 'Life'] as const)
      .filter((name) => moves[name] !== 0)
      .map((name) => ({
        ...{ name, from: valueOf(now[name]), to: valueOf(now[name] * (1 + moves[name])) },
      }));
    const lost = made.reduce(
      (sum, { fire: own = 0 }) => sum + own,
      isThere ? -(fire?.down ?? 0) : 0,
    );
    const burnt = fire === undefined ? [] : Object.entries(fireOf(fire.total + lost));
    const speed = made.reduce((product, { speed: own = 0 }) => product * (1 + own), 1);
    const others = [...burnt, ...(speed === 1 ? [] : [[SPEED, nowIn(SPEED) * speed] as const])].map(
      ([name, value]) => ({ name, from: valueOf(0), to: valueOf(value) }),
    );
    return { gain, pool, parts: { losses, moved: [...moved, ...others] } };
  };
};

type Fire = { readonly total: number; readonly down: number };

const FIRE_CAP = 75;
const SPEED = 'EffectiveMovementSpeedMod';

/** The outputs a total fire resistance gives. */
const fireOf = (total: number): Readonly<Record<string, number>> => ({
  FireResistTotal: total,
  FireResist: Math.min(FIRE_CAP, total),
  MissingFireResist: Math.max(0, FIRE_CAP - total),
});

type Asked = {
  readonly shop?: Shop;
  readonly items?: readonly EquippedItem[];
  readonly ask?: Partial<OutfitAsk>;
  readonly down?: (ids: string) => number;
  /** The share of its damage the build has in the other state. */
  readonly weaker?: number;
  /** The fire resistance of the build, and what of it goes in the other state. */
  readonly fire?: Fire;
  /** The build counts a planted banner. */
  readonly banner?: boolean;
  /** Which rows come back without numbers, because the engine was over its time. */
  readonly late?: (items: number, name: string) => boolean;
  readonly before?: (world: UpgradeWorld) => void;
  /** Told with every report. */
  readonly onReport?: (soFar: Outfit, world: UpgradeWorld) => void;
};

/** The same parts for a build with these outputs, and with the banner planted where it is. */
const withBase = (
  parts: UpgradeWorld['parts'],
  { banner, fire }: Pick<Asked, 'banner' | 'fire'>,
): UpgradeWorld['parts'] => ({
  ...parts,
  measure: async (ask) => {
    const done = await parts.measure(ask);
    if (!done.ok) {
      return done;
    }
    const { facts, outputs: own } = done.value.base;
    const planted = banner === true ? [['bannerPlanted', true] as const] : [];
    const input = new Map([...facts.config.input, ...planted]);
    const outputs = new Map([
      ...own,
      ...(fire === undefined ? [] : Object.entries(fireOf(fire.total))),
    ]);
    const base = { outputs, facts: { ...facts, config: { ...facts.config, input } } };
    return { ok: true, value: { ...done.value, base } };
  },
});

const LATE = { code: 'engine-timeout', message: 'over 60 s' } as const;

/** The same parts with an engine that is too slow for some rows. */
const withLate = (
  parts: UpgradeWorld['parts'],
  late: (items: number, name: string) => boolean,
): UpgradeWorld['parts'] => ({
  ...parts,
  measure: async (ask) => {
    const done = await parts.measure(ask);
    const rowOf = (row: Row): Row => {
      const { name, changes, marks } = row;
      return late(changes.length, name)
        ? { ...NO_NUMBERS, name, changes, marks, status: 'not-measured', reason: LATE }
        : row;
    };
    return done.ok
      ? { ok: true, value: { ...done.value, rows: done.value.rows.map(rowOf) } }
      : done;
  },
});

type Ran = { readonly world: UpgradeWorld; readonly answer: Result<Outfit, Refusal> };

export const outfit = async (asked: Asked = {}): Promise<Ran> => {
  const { shop = SHOP, items, ask = {}, before, onReport, down = () => 0, banner } = asked;
  const { late = () => false, weaker = 1, fire } = asked;
  const slots = ['Gloves', 'Boots', 'Belt'];
  const world = upgradeWorld(
    items ?? slots.map((slot) => worn(slot)),
    worthIn(shop, { down, weaker, ...(fire === undefined ? {} : { fire }) }),
  );
  world.market.search.standing(siteOf(shop));
  before?.(world);
  const parts = withLate(
    withBase(world.parts, {
      ...(banner === undefined ? {} : { banner }),
      ...(fire === undefined ? {} : { fire }),
    }),
    late,
  );
  const answer = await createOutfit(parts)(
    {
      ...{ build: world.ask.build, budget: DivineSchema.parse(3), slots },
      ...{ hold: [], alsoIn: [], later: false, top: 3, ...ask },
    },
    {
      ...{ signal: world.run.signal, step: world.upgradeRun.step, wait: () => undefined },
      report: (soFar) => {
        onReport?.(soFar, world);
      },
    },
  );
  return { world, answer };
};

export const valueIn = (answer: Result<Outfit, Refusal>): Outfit => {
  if (!answer.ok) {
    throw new Error(answer.error.message);
  }
  return answer.value;
};

export const idsIn = ({ sets }: Outfit): readonly string[] =>
  sets.map(({ role, items }) => `${role}: ${items.map(({ listing }) => listing.id).join(', ')}`);

export const textOf = (answer: Outfit): string =>
  outfitRows(answer, { site: 'https://trade.example', nowMs: 0 }, 'it works').join('\n');
