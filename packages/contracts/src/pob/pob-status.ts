// GET /pob/status (S40 R27, S41 R34), behind the token: engines alive, builds held, the files that do not parse, the PoB commits, the last engine death, the cap on engines and the held runs. GET /status has no member of it, so no reader of /status meets one it does not know.
import { z } from 'zod';
import { GameSchema, type Game } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { commandName } from './pob.ts';

/** One held run: the rows measured, the named steps done that are no row, and the rows left, null while their number is not known. */
export type PobRunStatus = {
  readonly runId: string;
  readonly command: string;
  readonly state: 'running' | 'finished' | 'cancelled';
  readonly done: number;
  readonly steps: number;
  readonly left: number | null;
};

/** No member holds a build's label or what PoB printed. */
export type PobStatus = {
  /** Engine processes alive now, per game. */
  readonly engines: { readonly poe1: number; readonly poe2: number };
  /** Null until a command has read the builds folder since the daemon's start, as `brokenFiles`: never 0. */
  readonly builds: number | null;
  /** S40 R10: the file names in the builds folder that do not parse. S43 AC45: those of the lines and the save records too, behind their folder. */
  readonly brokenFiles: readonly string[] | null;
  /** S41 R5: the file names in the items folder whose text is not the one their name says. */
  readonly brokenItems?: readonly string[];
  readonly commits: { readonly poe1: string; readonly poe2: string };
  /** Null when no engine died since the daemon's start; `atMs` is wall time. */
  readonly lastDeath: {
    readonly atMs: number;
    readonly game: Game;
    readonly reason: string;
  } | null;
  /**
   * S41 R29: the most engines of both games at once. `setBy` names the limit that gave the smallest number; a tie goes
   * to `game`, then `memory`, then `processors`, then `setting`.
   */
  readonly cap?: {
    readonly engines: number;
    readonly setBy: 'processors' | 'memory' | 'game' | 'setting';
  };
  readonly runs?: readonly PobRunStatus[];
  /** S43 R11a: the line files held. */
  readonly lines?: number;
  /** S43 R30: the save records held. */
  readonly saves?: number;
  /** S43 R29b: what the folder of copies holds. The module never cleans it. */
  readonly copies?: { readonly files: number; readonly bytes: number };
};

const count = z.int().min(0);
const text = z.string().min(1);

const pobStatusRaw = z.strictObject({
  engines: z.strictObject({ poe1: count, poe2: count }),
  builds: count.nullable(),
  brokenFiles: z.array(text).nullable(),
  brokenItems: z.array(text).exactOptional(),
  commits: z.strictObject({ poe1: text, poe2: text }),
  lastDeath: z.strictObject({ atMs: count, game: GameSchema, reason: text }).nullable(),
  cap: z
    .strictObject({
      engines: z.int().min(1),
      setBy: z.enum(['processors', 'memory', 'game', 'setting']),
    })
    .exactOptional(),
  runs: z
    .array(
      z.strictObject({
        runId: text,
        command: commandName,
        state: z.enum(['running', 'finished', 'cancelled']),
        done: count,
        steps: count,
        left: count.nullable(),
      }),
    )
    .exactOptional(),
  lines: count.exactOptional(),
  saves: count.exactOptional(),
  copies: z.strictObject({ files: count, bytes: count }).exactOptional(),
});
export const PobStatusSchema: z.ZodType<PobStatus> = pobStatusRaw satisfies SameType<
  PobStatus,
  typeof pobStatusRaw
>;
