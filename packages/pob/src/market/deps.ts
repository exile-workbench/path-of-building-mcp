// What the commands of the market stand on: the port to the daemon's doors, the folder of found listings, the trade site's own list of lines, and the wall clock.
import type { Game } from '@exile-workbench/contracts';
import type { ListingStore } from './listings/store.ts';
import type { MarketPort } from './port.ts';

/** The texts of each line the trade site lists, by its id. A few ids have two. */
export type SiteLines = ReadonlyMap<string, readonly string[]>;

export type MarketDeps = {
  readonly port: MarketPort;
  readonly listings: ListingStore;
  readonly siteStats: (game: Game) => SiteLines;
  /** UTC epoch milliseconds. */
  readonly nowMs: () => number;
  /** The trade site's origin, for the links. */
  readonly site: string;
};

// A member of an entry by its depth: the ids and texts of its options stand deeper.
const MEMBER = /^\t{4}\["(id|text)"\] = "([^"]*)"/gmu;

/** The lines in Path of Building's dump of the trade site's lines, `Data/TradeSiteStats.lua` of a game's checkout. Read at the first use. */
export const createSiteStats = (textOf: (game: Game) => string): MarketDeps['siteStats'] => {
  const held = new Map<Game, SiteLines>();
  return (game) => {
    const known = held.get(game);
    if (known !== undefined) {
      return known;
    }
    const lines = new Map<string, readonly string[]>();
    let id = '';
    for (const [, member, value = ''] of textOf(game).matchAll(MEMBER)) {
      if (member === 'id') {
        id = value;
      } else {
        lines.set(id, [...(lines.get(id) ?? []), value]);
      }
    }
    if (lines.size === 0) {
      throw new Error(`the ${game} list of the trade site's lines names none`);
    }
    held.set(game, lines);
    return lines;
  };
};
