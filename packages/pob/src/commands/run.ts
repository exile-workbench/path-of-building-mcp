// The pob module behind its two faces (Facade, S40 R22, R23): runs a command by its name over the engines and the held builds, and says what it holds from memory.
import { win32 } from 'node:path';
import type { PobCommand } from '@exile-workbench/contracts/pob';
import type { CommandAnswer } from '../answers/answer.ts';
import type { BrokenBuildFile, BuildStore } from '../builds/build-store.ts';
import type { Pool } from '../engine/pool.ts';
import { listingSource } from '../market/listings/store.ts';
import type { Runs } from '../runs/runs.ts';
import type { SavesHeld } from '../save/types.ts';
import { refuse, refused } from './command.ts';
import type { Command, PobDeps } from './command.ts';
import { stored, unknownBuild } from './held-build.ts';
import { inCommonOf } from './in-common.ts';
import { listingText } from './market-parts.ts';
import { refreshCharacter, type RefreshAsk } from './refresh-character.ts';
import { COMMANDS, POB_COMMANDS } from './registry.ts';

type PobState = {
  /** The engines alive per game and the last death, on the monotonic clock. */
  readonly engines: ReturnType<Pool['state']>;
  /** The held runs, the finished ones first. */
  readonly runs: ReturnType<Runs['live']>;
  /** Null until the first command read the builds folder: no disk call is made for a state. */
  readonly builds: {
    readonly held: number;
    /** File names without their path. */
    readonly broken: readonly BrokenBuildFile[];
    /** The same of the folder of item texts. */
    readonly brokenItems: readonly BrokenBuildFile[];
  } | null;
  /** The lines and the saves (S43 R11a, R29b, R30). Null as `builds`. */
  readonly kept:
    | (Pick<SavesHeld, 'records' | 'copies'> & {
        readonly lines: number;
        /** Files that give nothing, by their path under `pob`. */
        readonly broken: readonly string[];
      })
    | null;
};

export type Pob = {
  readonly commands: () => readonly PobCommand[];
  /** Answers or refuses. Rejects with the signal's reason once the caller is gone, and throws only on a defect. */
  readonly run: (command: string, args: unknown, signal: AbortSignal) => Promise<CommandAnswer>;
  /** The daemon's own import of a PoE2 character of his (S40 R31). Rejects as `run` does. */
  readonly refreshCharacter: (
    ask: RefreshAsk,
    signal: AbortSignal,
  ) => ReturnType<typeof refreshCharacter>;
  readonly state: () => PobState;
  /** Resolves once the engines are gone. What still runs answers `off`. */
  readonly stop: () => Promise<void>;
};

const BUILD_ID = 'build_id';

const unknownCommand = (name: string): CommandAnswer =>
  refused(
    refuse(
      'unknown-command',
      `There is no command "${name.slice(0, 64)}".`,
      `the commands: ${POB_COMMANDS.map((each) => each.name).join(', ')}`,
    ).error,
  );

// A call with no build at all is told which ones are held (AC10), not only that an argument is missing.
const misfitAnswer = async (
  { fields, refusal }: NonNullable<ReturnType<Command['misfit']>>,
  builds: BuildStore,
): Promise<CommandAnswer> =>
  fields.includes(BUILD_ID) && fields.every((field) => field === BUILD_ID)
    ? refused((await unknownBuild(null, { builds })).error)
    : refused(refusal);

export const createPob = (deps: PobDeps): Pob => {
  const { engines } = deps;
  const inCommon = inCommonOf(deps);
  deps.items.registerSource('L', listingSource(deps.market, listingText(engines)));
  const { runs } = inCommon;
  let builds: PobState['builds'] = null;
  let kept: PobState['kept'] = null;
  const remember = async (): Promise<void> => {
    const now = await stored(async () => ({
      held: (await deps.builds.list()).length,
      broken: await deps.builds.broken(),
      brokenItems: await deps.items.broken(),
    }));
    // A folder that cannot be read now keeps the last state.
    builds = now.ok ? now.value : builds;
    const files = await stored(async () => {
      const { records, copies, broken } = await deps.saves.held();
      const lines = (await deps.lines.broken()).map(({ file }) => win32.join('lines', file));
      return {
        ...{ records, copies, lines: (await deps.lines.counts()).files },
        broken: [...lines, ...broken.map((file) => win32.join('saves', file))],
      };
    });
    kept = files.ok ? files.value : kept;
  };
  return {
    commands: () => POB_COMMANDS,
    run: async (name, args, signal) => {
      const found = COMMANDS.find(({ listed }) => listed.name === name);
      if (found === undefined) {
        return unknownCommand(name);
      }
      const misfit = found.misfit(args);
      if (misfit !== null) {
        return misfitAnswer(misfit, deps.builds);
      }
      try {
        return await found.run(args, { ...inCommon, signal });
      } finally {
        await remember();
      }
    },
    refreshCharacter: async (ask, signal) => refreshCharacter(ask, { ...inCommon, signal }),
    state: () => ({ engines: engines.state(), runs: runs.live(), builds, kept }),
    stop: async () => {
      // The runs first, in one breath: what they ask for after it is answered `off`.
      await Promise.all([runs.stop(), engines.stop()]);
    },
  };
};
