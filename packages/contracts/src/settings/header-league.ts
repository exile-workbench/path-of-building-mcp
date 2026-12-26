// The league of a game (S31 R1; moved from the Hub's header-league.ts 23.12.2026, S15b R27): the configured one, or the line that none is.
import type { HubGame } from '../hub/screen.ts';
import { GAME_LABEL } from './league-notice.ts';

/** The two leagues of /status.config; `poe1League` is absent in the answer of a daemon older than S25. */
export type LeagueConfig = { readonly poe1League?: string; readonly poe2League: string };

/** The game's configured league, `''` with none. */
export const leagueOfGame = (game: HubGame, config: LeagueConfig): string =>
  game === 'poe1' ? (config.poe1League ?? '') : config.poe2League;

export const headerLeague = (game: HubGame, config: LeagueConfig): string => {
  const league = leagueOfGame(game, config);
  return league === '' ? `no ${GAME_LABEL[game]} league` : league;
};

/** Where the user opens Configure from anywhere: the overlay's tray item (patches/apt/0006). */
export const CONFIGURE_PLACE = 'tray icon, Configure Exile Workbench...';

/** The banner of a screen whose game has no configured league. */
export const noLeagueText = (game: HubGame): string =>
  `${headerLeague(game, { poe2League: '' })} is set, pick it here: ${CONFIGURE_PLACE}`;
