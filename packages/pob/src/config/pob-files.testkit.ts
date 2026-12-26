// PoB's own files of the pinned checkouts, for the tests that hold a table of this module against them. Test code only.
import { bundleReader } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';

/** A file under `src/` of the game's PoB, as text. */
export const readPob = (game: Game, path: string): string => {
  const root = new URL(
    `../../../../vendor/${game === 'poe1' ? 'pob1' : 'pob2'}/src/`,
    import.meta.url,
  );
  return Buffer.from(bundleReader(root)(path)).toString('utf8');
};
