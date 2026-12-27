// What the module keeps on disk, made in one place: the builds, the item texts, the lines, the saves and the exports over one data folder, with one set of chains, so no two works of a file meet.
import { win32 } from 'node:path';
import { createBuildStore, type BuildFiles } from '../builds/build-store.ts';
import type { BuildFileReader } from '../builds/read-build.ts';
import { createChains } from '../files/chains.ts';
import { createItemStore } from '../items/items.ts';
import { createLineStore } from '../lines/line-store.ts';
import { createStateStore } from '../lines/state-store.ts';
import { type SaveFolders, type SaveRules, WORKBENCH_SAVES } from '../save/name.ts';
import type { SaveFiles, Wait } from '../save/records.ts';
import { createBuildSaves } from '../save/save.ts';
import type { PobDeps } from './command.ts';
import { createHistory } from './history.ts';

/** Every disk call of the module: the daemon's fs adapter has them all. */
export type PobFiles = BuildFiles & BuildFileReader & SaveFiles;

type StoresDeps = {
  readonly files: PobFiles;
  /** The daemon's data folder: everything stands in `pob` under it. */
  readonly dataDir: string;
  readonly clock: { readonly nowMs: () => number };
  readonly wait: Wait;
  /** The setting `pob.buildsFolder` of each game, null when it is empty. */
  readonly buildsFolders: SaveFolders['builds'];
  /** Absent = those of Exile Workbench. */
  readonly saveRules?: SaveRules | undefined;
  readonly log: PobDeps['log'];
};

type Stores = Pick<
  PobDeps,
  'files' | 'builds' | 'items' | 'lines' | 'states' | 'history' | 'saves' | 'exports'
>;

/** `saves.start` is called once, before the first command. */
export const createStores = ({ files, dataDir, clock, wait, ...rest }: StoresDeps): Stores => {
  const { buildsFolders, saveRules = WORKBENCH_SAVES, log } = rest;
  const { inTurn } = createChains();
  const dirOf = (name: string): string => win32.join(dataDir, 'pob', name);
  const builds = createBuildStore({ files, dir: dirOf('builds'), clock });
  const lines = createLineStore({ files, dir: dirOf('lines'), clock, inTurn });
  return {
    ...{ files, builds, lines },
    states: createStateStore({ files, dir: dirOf('lines'), clock, inTurn }),
    items: createItemStore({ files, dir: dirOf('items') }),
    history: createHistory({ files, lines, log }),
    saves: createBuildSaves({
      ...{ files, dataDir, clock, wait, inTurn, buildsFolders, saveRules, builds, lines },
    }),
    exports: { files, dataDir, wait, inTurn },
  };
};
