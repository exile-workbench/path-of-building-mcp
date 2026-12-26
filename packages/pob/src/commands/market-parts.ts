// What the commands of the market ask Path of Building for one build (S42 R6, R17, R23, R39): the parts of a run of `upgrades`, and the recipe of an anoint.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { ConfigOption, EquippedItem } from '../engine/protocol.ts';
import type { Row } from '../measure/row.ts';
import type { UpgradeParts } from '../market/upgrade-types.ts';
import type { StoredListing } from '../market/types.ts';
import type { WeightsDeps } from '../market/plan/weights.ts';
import { list, readListing, weigh } from './ask-engine.ts';
import type { AskedBuild, EngineCall } from './ask-engine.ts';
import { refusalOf } from './candidates.ts';
import type { Call } from './command.ts';

/** The words of each anoint of a worn item by its notable. Empty words = the active tree names no recipe. */
export const anointsOf = async (
  build: AskedBuild,
  { text, slot }: Pick<EquippedItem, 'text' | 'slot'>,
  call: Call,
): Promise<Result<ReadonlyMap<string, readonly string[]>, Refusal>> => {
  const read = await readListing(build, { slot, from: { text } }, call);
  if (!read.ok) {
    return read;
  }
  return 'refused' in read.value
    ? { ok: false, error: refusalOf(read.value.refused) }
    : {
        ok: true,
        value: new Map(read.value.anoints.map(({ notable, recipe }) => [notable, recipe])),
      };
};

/** The lines of a slot by the pages of the engine (R6). */
export const weighPage =
  (engines: Call['engines']): WeightsDeps['ask'] =>
  async (build, page, options) => {
    const weighed = await weigh(build, page, { engines, ...options });
    if (!weighed.ok) {
      return weighed;
    }
    return 'refused' in weighed.value
      ? { ok: false, error: refusalOf(weighed.value.refused) }
      : { ok: true, value: weighed.value };
  };

// Reading an item takes a build and a slot, and what is read depends on neither.
const BLANK = {
  poe1: '<PathOfBuilding><Build level="1" targetVersion="3_0"/></PathOfBuilding>',
  poe2: '<PathOfBuilding2><Build level="1" targetVersion="0_1"/></PathOfBuilding2>',
} as const;
const ANY_SLOT = 'Body Armour';

/** PoB's text of a found listing, or why there is none. */
export const listingText =
  (engines: Call['engines']) =>
  async ({ handle, game, item }: StoredListing): Promise<Result<string, string>> => {
    const call: EngineCall = { engines, signal: new AbortController().signal };
    const from = { json: JSON.stringify(item) };
    const read = await readListing(
      { id: handle, game, xml: BLANK[game] },
      { slot: ANY_SLOT, from },
      call,
    );
    if (!read.ok) {
      return { ok: false, error: read.error.message };
    }
    return 'refused' in read.value
      ? { ok: false, error: read.value.refused.message }
      : { ok: true, value: read.value.text };
  };

const recipeOf =
  (call: Call): UpgradeParts['recipeOf'] =>
  async (build, worn, signal) => {
    const anoints = await anointsOf(build, worn, { ...call, signal });
    if (!anoints.ok) {
      return anoints;
    }
    const recipes = [...anoints.value.values()];
    const isNamed = recipes.length > 0 && recipes.every((words) => words.length > 0);
    return { ok: true, value: isNamed ? recipes.flat() : null };
  };

const readFound =
  (call: Call): UpgradeParts['read'] =>
  async (build, { slot, listing }, signal) => {
    const from = { json: JSON.stringify(listing.item) };
    const read = await readListing(build, { slot, from }, { ...call, signal });
    if (read.ok) {
      return read.value;
    }
    const { code, message } = read.error;
    return { refused: { code, message } };
  };

const uniqueList =
  (call: Call): UpgradeParts['uniqueList'] =>
  async (build, slot, signal) => {
    const listed = await list(build, { list: 'uniques', slot }, { ...call, signal });
    if (!listed.ok) {
      return listed;
    }
    return 'refused' in listed.value
      ? { ok: false, error: refusalOf(listed.value.refused) }
      : { ok: true, value: listed.value.rows };
  };

type Asked = {
  readonly build: PobBuild;
  /** PoB's config options of its game. */
  readonly options: readonly ConfigOption[];
  /** Told as a listing, a unique or a blank item is measured. */
  readonly onRow: (row: Row) => void;
};

export const upgradeParts = ({ build, options, onRow }: Asked, call: Call): UpgradeParts => {
  const { market, clock, guide } = call;
  const runId = call.runId === undefined ? {} : { runId: call.runId };
  return {
    port: market.port,
    clock: { ...clock, nowMs: market.nowMs },
    measure: async (ask) => call.measure({ ...ask, ...runId, build, options, onRow }),
    weightsOf: async (ask) => call.weightsOf({ ...ask, ...runId }),
    siteStats: market.siteStats,
    read: readFound(call),
    uniqueList: uniqueList(call),
    recipeOf: recipeOf(call),
    listings: market.listings,
    guide,
  };
};
