// What the commands of the market stand on (S42 R1, R27): the port to the daemon's doors, the folder of found listings, the trade site's own list of lines, and the wall clock.
import type { Game } from '@exile-workbench/contracts';
import type { ListingStore } from './listings/store.ts';
import type { SiteStats } from './plan/query.ts';
import type { MarketPort } from './port.ts';

export type MarketDeps = {
  readonly port: MarketPort;
  readonly listings: ListingStore;
  readonly siteStats: (game: Game) => SiteStats;
  /** UTC epoch milliseconds. */
  readonly nowMs: () => number;
  /** The trade site's origin, for the links. */
  readonly site: string;
};

/** The ids in Path of Building's dump of the trade site's lines, `Data/TradeSiteStats.lua` of a game's checkout. Read at the first use. */
export const createSiteStats = (textOf: (game: Game) => string): MarketDeps['siteStats'] => {
  const held = new Map<Game, SiteStats>();
  return (game) => {
    const known =
      held.get(game) ??
      new Set([...textOf(game).matchAll(/\["id"\] = "([^"]+)"/gu)].map(([, id = '']) => id));
    if (known.size === 0) {
      throw new Error(`the ${game} list of the trade site's lines names none`);
    }
    held.set(game, known);
    return known;
  };
};
