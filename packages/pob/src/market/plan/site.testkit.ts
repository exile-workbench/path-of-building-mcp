// Test kit of the trade site as this repo holds it: PoB's dump of its lines (TradeSiteStats.lua). Test code only: nothing in the package imports it.
import { bundleReader } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';

export const readVendor = (path: string): string =>
  Buffer.from(bundleReader(new URL('../../../../../vendor/', import.meta.url))(path))
    .toString('utf8')
    .replaceAll('\r', '');
export const POB = { poe1: 'pob1', poe2: 'pob2' } as const;

/** The ids of the lines the site lists. */
export const siteStats = (game: Game): ReadonlySet<string> =>
  new Set(
    Array.from(
      readVendor(`${POB[game]}/src/Data/TradeSiteStats.lua`).matchAll(/\["id"\] = "([^"]+)"/g),
      ([, id]) => id ?? '',
    ),
  );
