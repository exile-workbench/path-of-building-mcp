// Opens Path of Building in a host (the daemon, the MCP server of its own): the checkouts, the reference builds, the stores and the engines made into one `Pob`, or the reason why there is none.
import { join } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import type { BuildStore } from '../builds/build-store.ts';
import type { PobDeps } from '../commands/command.ts';
import { createPob, type Pob } from '../commands/run.ts';
import { createStores } from '../commands/stores.ts';
import type { Machine } from '../engine/cap.ts';
import { guardedPool } from '../engine/guarded-pool.ts';
import { createNodeStart } from '../engine/node-process.ts';
import { createPool, type Pool } from '../engine/pool.ts';
import { readReferences } from '../engine/reference.ts';
import { rememberingPool } from '../engine/remembering-pool.ts';
import { reasonOf } from '../files/json-file.ts';
import { createSiteStats, type MarketDeps } from '../market/deps.ts';
import { createListingStore } from '../market/listings/store.ts';
import type { SaveRules } from '../save/name.ts';
import { createDisk, type Disk } from './disk.ts';
import type { HostLogger } from './logger.ts';
import { readPobPlace, whyMoved, type PobPlace } from './place.ts';

/** The engine child's entry beside the program's own (its tsdown.config.ts). */
const ENGINE_ENTRY = 'pob-engine.mjs';

/** Enough of the clock's 32 hex digits to never meet again, short enough to be written by hand. */
const RUN_ID_LENGTH = 12;

/** The build each engine proves itself on, beside the engine's Lua files. */
const REFERENCES = ['lua', 'reference'] as const;

const SITE_STATS = ['src', 'Data', 'TradeSiteStats.lua'] as const;

export type HostClock = PobDeps['clock'] & {
  readonly sleep: (ms: number) => Promise<void>;
  /** 32 hex digits, never the same twice. */
  readonly runId: () => string;
};

type HostDeps = Pick<PobDeps, 'doors' | 'characterLoading' | 'hiddenArguments'> & {
  /** The program's name, for "build it again". */
  readonly program: string;
  /** Holds the engine's entry, `lua` and pob-place.json. */
  readonly binDir: string;
  /** Everything the commands keep stands in `pob` under it. One process at a time may hold it. */
  readonly dataDir: string;
  /** Where each game's Path of Building lists its builds. Empty = a save stands in the data folder. */
  readonly buildsFolder: Readonly<Record<Game, string>>;
  /** Absent = those of Exile Workbench. */
  readonly saveRules?: SaveRules;
  readonly market: Pick<MarketDeps, 'port' | 'site'>;
  readonly machine: Machine;
  readonly clock: HostClock;
  readonly logger: HostLogger;
  /** The test seam: plays the engines and the doors. Absent in production. */
  readonly create?: typeof createPob;
};

/** What a host runs. */
export type OpenedPob = {
  readonly pob: Pob;
  readonly versions: PobPlace['versions'];
  readonly builds: BuildStore;
  readonly engines: Pool;
};

type References = ReturnType<typeof readReferences>;

/** `what`: the words for the file in a refusal, with no folder of this PC. */
const textAt = (disk: Disk, path: string, what: string): string => {
  try {
    return new TextDecoder().decode(disk.readNow(path));
  } catch (error) {
    throw new Error(`${what} cannot be read`, { cause: error });
  }
};

const referencesIn = (binDir: string, disk: Disk): Result<References, string> => {
  const dir = join(binDir, ...REFERENCES);
  let found: Result<References, string>;
  try {
    found = { ok: true, value: readReferences((file) => textAt(disk, join(dir, file), file)) };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    found = {
      ok: false,
      error: `the builds the engines prove themselves on are not whole: ${why}`,
    };
  }
  return found;
};

/** Ends the replaces a stop left open. A disk that fails now stops no command: the next save of the file tries again. */
const finishSaves = async (
  saves: ReturnType<typeof createStores>['saves'],
  logger: HostLogger,
): Promise<void> => {
  try {
    const { finished, waiting, broken } = await saves.start();
    if (finished.length + waiting.length + broken.length > 0) {
      logger.warn(
        { finished: finished.length, waiting: waiting.length, broken: broken.length },
        'pob.saves-finished',
      );
    }
  } catch (error) {
    logger.warn({ reason: reasonOf(error) }, 'pob.saves-not-read');
  }
};

const logOf = (logger: HostLogger) => ({
  warn: (fields: object) => {
    logger.warn(fields);
  },
  info: (fields: object) => {
    logger.info(fields);
  },
});

const folderOrNone = (folder: string): string | null => (folder === '' ? null : folder);

type Found = {
  readonly disk: Disk;
  readonly place: PobPlace;
  readonly references: References;
  readonly moved: (game: Game) => Promise<string | null>;
};

const madeOf = async (deps: HostDeps, found: Found): Promise<OpenedPob> => {
  const { binDir, dataDir, clock, logger, machine, buildsFolder, market } = deps;
  const { disk, references, moved } = found;
  const { dirs, versions } = found.place;
  const log = logOf(logger);
  const stores = createStores({
    ...{ files: disk, dataDir, clock, log, wait: async (ms) => clock.sleep(ms) },
    buildsFolders: { poe1: folderOrNone(buildsFolder.poe1), poe2: folderOrNone(buildsFolder.poe2) },
    saveRules: deps.saveRules,
  });
  await finishSaves(stores.saves, logger);
  const pool = createPool({
    start: createNodeStart(join(binDir, ENGINE_ENTRY)),
    ...{ clock, log, machine, dirs, references },
  });
  const engines = guardedPool(rememberingPool(pool, clock), moved);
  const pob = (deps.create ?? createPob)({
    ...stores,
    ...{ doors: deps.doors, characterLoading: deps.characterLoading },
    hiddenArguments: deps.hiddenArguments,
    market: {
      ...market,
      listings: createListingStore({ files: disk, dir: join(dataDir, 'pob', 'listings'), clock }),
      siteStats: createSiteStats((game) =>
        textAt(disk, join(dirs[game], ...SITE_STATS), `${SITE_STATS.join('/')} of ${game}`),
      ),
      nowMs: clock.nowMs,
    },
    ...{ engines, versions, clock, log },
    newRunId: () => `r${clock.runId().slice(0, RUN_ID_LENGTH)}`,
  });
  return { pob, versions, builds: stores.builds, engines };
};

/** No engine is started: the first command that needs one does. */
export const openPob = async (deps: HostDeps): Promise<Result<OpenedPob, string>> => {
  const { binDir, program, logger } = deps;
  const disk = createDisk();
  const place = await readPobPlace(binDir, disk);
  if (!place.ok) {
    return place;
  }
  const references = referencesIn(binDir, disk);
  if (!references.ok) {
    return references;
  }
  const moved: Found['moved'] = async (game) =>
    whyMoved(game, place.value, { files: disk, program });
  const [poe1, poe2] = await Promise.all([moved('poe1'), moved('poe2')]);
  if (poe1 !== null && poe2 !== null) {
    return { ok: false, error: `${poe1}; ${poe2}` };
  }
  if (poe1 !== null || poe2 !== null) {
    logger.warn({ reason: poe1 ?? poe2 }, 'pob.game-off');
  }
  const found = { disk, place: place.value, references: references.value, moved };
  return { ok: true, value: await madeOf(deps, found) };
};
