// The market of a bench: the fake doors, the folder of listings in memory, Path of Building's own list of the site's lines, and an engine that weighs one line and reads a listing as its name and base. Test code only.
import { bundleReader } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import { z } from 'zod';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { EngineRequest, ReadListing } from '../engine/protocol.ts';
import type { Weighed } from '../engine/weights-request.ts';
import { createSiteStats, type MarketDeps } from '../market/deps.ts';
import { listingsFolder } from '../market/listings/listings.testkit.ts';
import { fakeMarket, type FakeMarket } from '../market/market.testkit.ts';

/** Where the links of a bench lead. */
const SITE = 'https://trade.example';

const POB = { poe1: 'pob1', poe2: 'pob2' } as const;

/** As the daemon reads it, from the vendored checkout. */
const vendoredStats = (): MarketDeps['siteStats'] =>
  createSiteStats((game) => {
    const read = bundleReader(new URL('../../../../vendor/', import.meta.url));
    return Buffer.from(read(`${POB[game]}/src/Data/TradeSiteStats.lua`)).toString('utf8');
  });

export type MarketBench = {
  readonly market: FakeMarket;
  readonly folder: ReturnType<typeof listingsFolder>;
  readonly deps: MarketDeps;
};

export const marketBench = (): MarketBench => {
  const market = fakeMarket();
  const folder = listingsFolder();
  return {
    market,
    folder,
    deps: {
      port: market.port,
      listings: folder.start(),
      siteStats: vendoredStats(),
      nowMs: folder.nowMs,
      site: SITE,
    },
  };
};

/** Life is worth something and nothing else is. */
const weighedLife = (): Weighed => ({
  base: 'Gold Ring',
  lines: [
    {
      ...{ id: 'explicit.stat_3299347043', text: '+60 to maximum Life' },
      ...{ value: 60, gain: 0.06, understood: true },
    },
  ],
  ...{ skipped: [], last: null },
});

type ReadAsk = Extract<EngineRequest, { readonly op: 'read-listing' }>;

const MembersSchema = z.object({ id: z.string().catch(''), typeLine: z.string().catch('') });

/** A listing as the item text the bench's other requests know: its rarity, its id as its name, its base. */
const readAsText = ({ from }: ReadAsk): ReadListing => {
  const json = 'json' in from ? parseJsonText(from.json) : null;
  const { id, typeLine } = MembersSchema.parse(json?.ok === true ? json.value : {});
  const text = 'text' in from ? from.text : ['Rarity: RARE', id, typeLine].join('\n');
  return {
    ...{ text, fits: true, notRead: [], anoints: [] },
    item: { ...equippedItem({ text }), slot: null, use: 'not-worn', useCause: null },
  };
};

export const marketReply = (
  request: ReadAsk | Extract<EngineRequest, { readonly op: 'weights' }>,
): { readonly ok: true; readonly value: ReadListing | Weighed } => ({
  ok: true,
  value: request.op === 'weights' ? weighedLife() : readAsText(request),
});
