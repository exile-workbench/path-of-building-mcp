// The shape of a command (Command pattern): one schema, one purpose and one run each, so both faces and the checks read the same object.
import type { Game, Result } from '@exile-workbench/contracts';
import type { LoadedCharacter, PobCommand } from '@exile-workbench/contracts/pob';
import { z } from 'zod';
import type { CommandAnswer, Refusal, RefusalCode } from '../answers/answer.ts';
import { cutRows, TEXT_LIMIT } from '../answers/cut.ts';
import type { BuildStore } from '../builds/build-store.ts';
import type { BuildFileReader, ServedVersions } from '../builds/read-build.ts';
import type { NameIndex } from '../changes/names.ts';
import type { DoorsPort } from '../doors/port.ts';
import type { Pool } from '../engine/pool.ts';
import type { ConfigOption } from '../engine/protocol.ts';
import type { ItemStore } from '../items/items.ts';
import type { LineStore } from '../lines/line-store.ts';
import type { StateStore } from '../lines/state-store.ts';
import type { MarketDeps } from '../market/deps.ts';
import type { createWeights } from '../market/plan/weights.ts';
import type { Guide } from '../measure/guide.ts';
import type { MeasureOnRecord } from '../measure/on-record.ts';
import type { Runs } from '../runs/runs.ts';
import type { BuildSaves, ExportDeps } from '../save/types.ts';
import { inOwnWords, issueWords } from './argument-words.ts';
import type { OtherWords } from './argument-words.ts';
import type { EndedRun } from './ended-run.ts';
import type { History } from './history.ts';

export type PobDeps = {
  readonly engines: Pool;
  readonly builds: BuildStore;
  readonly items: ItemStore;
  readonly lines: LineStore;
  /** The standing state of each character, by its line. */
  readonly states: StateStore;
  readonly history: History;
  readonly saves: BuildSaves;
  readonly exports: ExportDeps;
  /** The daemon's way to characters, links and ladder builds. */
  readonly doors: DoorsPort;
  /**
   * Called once by each `load` with `character` whose build is held; the answered function is told that build,
   * then its proposal's. Neither throws.
   */
  readonly characterLoading: (game: Game) => (character: LoadedCharacter) => void;
  readonly versions: ServedVersions;
  /** The daemon's clock: wall time, and the monotonic one for what is counted. */
  readonly clock: {
    readonly nowMs: () => number;
    readonly monoMs: () => number;
    readonly setTimer: (ms: number, fn: () => void) => () => void;
  };
  /** The disk calls a build file needs. */
  readonly files: BuildFileReader;
  /** The daemon's log. */
  readonly log: { readonly info: (fields: object) => void };
  /** The id of a held run, never the same twice, over restarts too. */
  readonly newRunId: () => string;
  /** The arguments this host leaves out of what it shows, by command: no refusal offers them. */
  readonly hiddenArguments?: Readonly<Record<string, readonly string[]>> | undefined;
  /** The trade site and its prices, by the daemon's doors. */
  readonly market: MarketDeps;
};

/** What one run of a command works with. */
export type Call = PobDeps & {
  /** The caller's. Aborted = the run rejects with its reason. */
  readonly signal: AbortSignal;
  /** PoB's config options, read once per game: they change with the checkout alone. */
  readonly optionsHeld: Map<Game, readonly ConfigOption[]>;
  /** What a name means, by game and tree version: both change with the checkout alone. */
  readonly namesHeld: Map<string, NameIndex>;
  /** The one way a candidate is measured. */
  readonly measure: MeasureOnRecord;
  /** The worth of the lines of a slot, held over the calls. */
  readonly weightsOf: ReturnType<typeof createWeights>['weightsOf'];
  readonly runs: Runs;
  readonly guide: Pick<Guide, 'planOf'>;
  readonly logRun: (run: EndedRun) => void;
  /** The held run this work belongs to: its requests wait behind single ones. Absent = a single call. */
  readonly runId?: string;
};

/** `data` holds the facts of `text` as plain JSON. */
export type Answered = { readonly text: string; readonly data: unknown };

/** Arguments that break the schema: which ones, and the refusal that says how. */
type Misfit = { readonly fields: readonly string[]; readonly refusal: Refusal };

export type Command = {
  /** What both faces list. */
  readonly listed: PobCommand;
  /** Null when the arguments fit. */
  readonly misfit: (args: unknown) => Misfit | null;
  readonly run: (args: unknown, call: Call) => Promise<CommandAnswer>;
};

type CommandFields<Args extends z.ZodType> = {
  readonly name: string;
  /** The command's prompt: when to use it, what it returns, its limits. */
  readonly purpose: string;
  readonly args: Args;
  readonly otherWords?: OtherWords;
  readonly run: (args: z.infer<Args>, call: Call) => Promise<Result<Answered, Refusal>>;
};

const ISSUES_SHOWN = 5;

type Expected = {
  readonly name: string;
  /** The JSON schema of the arguments, as both faces list it. */
  readonly schema: PobCommand['args'];
  readonly hidden?: readonly string[] | undefined;
};

const misfitOf = (
  { name, schema, hidden = [] }: Expected,
  raw: unknown,
  { issues }: z.ZodError,
): Misfit => {
  const shown = namesOf(schema['properties']).filter((each) => !hidden.includes(each));
  const told = issues.slice(0, ISSUES_SHOWN).map((issue) => issueWords(schema, raw, issue));
  return {
    fields: issues.map(({ path }) => String(path[0] ?? '')),
    refusal: {
      code: 'bad-arguments',
      message: `The arguments of \`${name}\` do not fit, nothing was done. ${told.join('. ')}`,
      hint: `\`${name}\` takes: ${shown.join(', ')}`,
    },
  };
};

const namesOf = (properties: unknown): readonly string[] =>
  typeof properties === 'object' && properties !== null ? Object.keys(properties) : [];

export const refused = (refusal: Refusal): CommandAnswer => ({ ok: false, ...refusal });

/** Hides the argument type of one command, so one list can hold them all. */
export const command = <Args extends z.ZodType>({
  name,
  purpose,
  args,
  otherWords = {},
  run,
}: CommandFields<Args>): Command => {
  const schema = { ...z.toJSONSchema(args, { io: 'input' }) };
  return {
    listed: { name, purpose, args: schema },
    misfit: (given) => {
      const raw = inOwnWords(given, otherWords);
      const parsed = args.safeParse(raw);
      return parsed.success ? null : misfitOf({ name, schema }, raw, parsed.error);
    },
    run: async (given, call) => {
      const raw = inOwnWords(given, otherWords);
      const parsed = args.safeParse(raw);
      if (!parsed.success) {
        const hidden = call.hiddenArguments?.[name];
        return refused(misfitOf({ name, schema, hidden }, raw, parsed.error).refusal);
      }
      const done = await run(parsed.data, call);
      return done.ok ? { ok: true, ...done.value } : refused(done.error);
    },
  };
};

type Refused = { readonly ok: false; readonly error: Refusal };

export const refuse = (code: RefusalCode, message: string, hint?: string): Refused => ({
  ok: false,
  error: { code, message, ...(hint === undefined ? {} : { hint }) },
});

/** An answer whose text keeps the size. `more` says which argument shows what was cut. */
export const answer = (
  rows: readonly string[],
  more: string,
  data: unknown,
): { readonly ok: true; readonly value: Answered } => ({
  ok: true,
  value: { text: cutRows(rows, TEXT_LIMIT, more), data },
});

/** The one argument every command about a build has. */
export const buildIdArgument = (): z.ZodString =>
  z
    .string()
    .max(64)
    .describe(
      'The id of a held build as `load`, `change` and `builds` print it, b and 12 hex digits',
    );
