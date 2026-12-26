// `upgrades` over the fake market for its tests: a worn build, a trade site that answers by slot, and every part of the run. Test code only.
import type { AgentSearchAnswer } from '@exile-workbench/contracts';
import { buildOf } from '../answers/answers.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { EquippedItem } from '../engine/protocol.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { listingsFolder } from './listings/listings.testkit.ts';
import type { SearchAsk } from './port.ts';
import { page, slotWorld, wearing, type SlotWorld, type Worth } from './slot.testkit.ts';
import { SPEND_LIMITS, type WeightedLine } from './types.ts';
import { openRun, type Opened } from './upgrade-run.ts';
import type { UpgradeAsk, UpgradeParts, UpgradeRun, Upgrades } from './upgrade-types.ts';

const LIFE: WeightedLine = {
  ...{ id: 'explicit.stat_3299347043', text: '+60 to maximum Life' },
  ...{ value: 60, gain: 0.06, understood: true, weight: 0.001 },
} as const;

/** A rare item of the slot, named after it. */
export const worn = (slot: string, more: Partial<EquippedItem> = {}): EquippedItem => {
  const type = slot.replace(/^Squire /u, '').replace(/ \d+(?: Swap)?$/u, '');
  return equippedItem({ slot, type, name: `Old ${slot}`, base: `${type} Base`, ...more });
};

export type UpgradeWorld = SlotWorld & {
  readonly parts: UpgradeParts;
  readonly ask: UpgradeAsk;
  readonly upgradeRun: UpgradeRun;
  /** What the run told, in its order. */
  readonly told: readonly Upgrades[];
  readonly steps: readonly string[];
};

/** What a query asks for: the name of a unique, or the site's category. */
export const searchedFor = ({ query }: SearchAsk): string => {
  const said = JSON.stringify(query);
  return (
    /"name":"([^"]+)"/u.exec(said)?.[1] ??
    /"category":\{"option":"([^"]+)"/u.exec(said)?.[1] ??
    'nothing'
  );
};

export const isByPrice = ({ query }: SearchAsk): boolean =>
  JSON.stringify(query['sort']).includes('price');

/** Every slot finds 30 of its own: a ring `accessoryringsumx0` and so on. */
export const thirtyEach = (ask: SearchAsk): AgentSearchAnswer => {
  const sort = isByPrice(ask) ? 'price' : 'sum';
  const { offset = 0 } = ask;
  return page(`${searchedFor(ask).replaceAll(/[^A-Za-z]/gu, '')}${sort}`, { offset });
};

/** The run of a whole build, opened: what the parts of a search take. */
export const openedOn = async ({ parts, ask, upgradeRun }: UpgradeWorld): Promise<Opened> => {
  const opened = await openRun(parts, {
    ...{ ask, run: upgradeRun, scope: 'all', purpose: 'a test' },
    ...{ limits: SPEND_LIMITS.outfit, slots: [] },
  });
  if (!opened.ok) {
    throw new Error(opened.error.message);
  }
  return opened.value;
};

export const upgradeWorld = (
  items: readonly EquippedItem[],
  worth: (text: string) => Worth = () => ({ gain: 0 }),
  squire?: SquireFacts,
): UpgradeWorld => {
  const world = slotWorld(worth, SPEND_LIMITS.slot, wearing(items, squire));
  const { time, market, engine, run } = world;
  market.search.standing(thirtyEach);
  const folder = listingsFolder();
  const told: Upgrades[] = [];
  const steps: string[] = [];
  return {
    ...world,
    told,
    steps,
    parts: {
      port: market.port,
      clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer, nowMs: folder.nowMs },
      measure: engine.measureBuild,
      weightsOf: async ({ row, worn: base }) =>
        Promise.resolve({
          ok: true,
          value: {
            ...{ complete: true, base: base ?? row.types[0], lines: [LIFE], unweighed: [] },
            ids: [LIFE.id],
          },
        }),
      siteStats: () => new Set([LIFE.id]),
      read: async (_, { listing }) => Promise.resolve({ text: listing.id, fits: true }),
      uniqueList: async () => Promise.resolve({ ok: true, value: [] }),
      recipeOf: async () => Promise.resolve({ ok: true, value: null }),
      listings: folder.start(),
      guide: {
        planOf: async () => Promise.resolve({ ok: true, value: { candidates: [], first: [] } }),
      },
    },
    ask: { build: buildOf('poe2'), cap: null, must: [], later: false, top: 5 },
    upgradeRun: {
      signal: run.signal,
      report: (soFar) => {
        told.push(soFar);
      },
      step: (text) => {
        steps.push(text);
      },
      wait: () => undefined,
    },
  };
};
