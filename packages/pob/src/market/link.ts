// The links to the trade site's own searches (S42 R26): each listing has the search that found it first, and a search that found nothing has no link.
import type { Game } from '@exile-workbench/contracts';
import { agoText } from '../answers/age.ts';
import type { FoundListing, LookResult, StoredListing } from './types.ts';

const MINUTE_MS = 60_000;

const SEARCH_PATHS = {
  poe1: '/trade/search/',
  poe2: '/trade2/search/poe2/',
} as const satisfies Readonly<Record<Game, string>>;

/** `site` is the trade site's origin: only the daemon's own transport may name it. */
export const linkOf = (
  site: string,
  { game, league, queryId }: Pick<StoredListing, 'game' | 'league' | 'queryId'>,
): string =>
  new URL(`${SEARCH_PATHS[game]}${encodeURIComponent(league)}/${encodeURIComponent(queryId)}`, site)
    .href;

/** The link of one look with the age of its search. Null when it found nothing: there is nothing to open. */
export const lookLinkText = (site: string, game: Game, look: LookResult): string | null => {
  const { league, queryId, total, idsAvailable, ageMinutes } = look;
  return total === 0 || idsAvailable === 0
    ? null
    : `${linkOf(site, { game, league, queryId })}, searched ${agoText(ageMinutes * MINUTE_MS)}`;
};

type ListingOfLook = { readonly listing: FoundListing; readonly look: LookResult };

/** Every listing once, with the look that found it first. `looks` in the order they were sent. */
export const rowsWithLook = (looks: readonly LookResult[]): readonly ListingOfLook[] => {
  const first = new Map<string, ListingOfLook>();
  for (const look of looks) {
    for (const listing of look.listings) {
      if (!first.has(listing.id)) {
        first.set(listing.id, { listing, look });
      }
    }
  }
  return [...first.values()];
};
