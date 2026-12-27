// A command whose work may outlive its call: it starts a run or joins an equal one, waits, and answers the run as it stands. `run` answers the same one later, by the same words.
import { isDeepStrictEqual } from 'node:util';
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import { HOW_READ } from '../runs/runs.ts';
import type { HeldRun, Runs } from '../runs/runs.ts';
import { refuse } from './command.ts';
import type { Answered, Call } from './command.ts';

const WAIT_S = 45;
const MAX_WAIT_S = 50;
const ROWS_SHOWN = 20;
const MAX_ROWS = 1500;

export const waitArgument = (): z.ZodDefault<z.ZodInt> =>
  z
    .int()
    .min(0)
    .max(MAX_WAIT_S)
    .default(WAIT_S)
    .describe(
      'How many seconds the call waits before it answers what is ready. The work goes on after it, `run` reads the rest',
    );

export const rowsArgument = (): z.ZodDefault<z.ZodInt> =>
  z
    .int()
    .min(1)
    .max(MAX_ROWS)
    .default(ROWS_SHOWN)
    .describe('How many rows the answer shows, the best first');

/** How one reader wants a run shown. */
export type Show = {
  readonly rows: number;
  /** Which so many rows, from 1. Absent = the first ones. */
  readonly page?: number | undefined;
};

/** A command's own words for its run, at any moment of it. */
export type RunText = (run: HeldRun, show: Show) => Result<Answered, Refusal>;

type Ask = Parameters<Runs['start']>[0];
type Reading = Show & {
  readonly waitS: number;
  readonly text: RunText;
  readonly build: Pick<PobBuild, 'id' | 'game'>;
  /** What a row measured, as plain data. Null = nothing. */
  readonly measuredOf: (row: unknown) => unknown;
};

/** The work, with one line in the log however it ends. */
const logged =
  ({ command, work }: Ask, { build, measuredOf }: Reading, call: Call): Ask['work'] =>
  async (context) => {
    const { clock, versions, logRun } = call;
    const startedMs = clock.monoMs();
    const measured: unknown[] = [];
    const report = (row: unknown): void => {
      measured.push(measuredOf(row));
      context.report(row);
    };
    try {
      return await work({ ...context, report });
    } finally {
      logRun({
        ...{ command, game: build.game, buildId: build.id, pin: versions[build.game].commit },
        ...{ tookMs: clock.monoMs() - startedMs, measured: measured.filter((of) => of !== null) },
      });
    }
  };

/** What a call asks for, without how it is read. */
const askedIn = (args: Ask['args']): object =>
  Object.fromEntries(Object.entries(args).filter(([name]) => !HOW_READ.includes(name)));

/**
 * The newest run of an equal call that waits, goes on or has an answer, null when none is held. A later page is read off it:
 * measured again it would cost the whole work, and its rows could stand in another order.
 */
export const heldRunOf = async (
  { command, args }: Pick<Ask, 'command' | 'args'>,
  { runs, signal }: Pick<Call, 'runs' | 'signal'>,
): Promise<HeldRun | null> => {
  const asked = askedIn(args);
  const held = runs.live().filter((each) => each.command === command && each.state !== 'cancelled');
  for (const { runId } of held.toReversed()) {
    const run = await runs.read(runId, { waitMs: 0, signal });
    const isAnswer = run.ok && (run.value.result === null || run.value.head !== null);
    if (isAnswer && isDeepStrictEqual(askedIn(run.value.args), asked)) {
      return run.value;
    }
  }
  return null;
};

/** The run the call is answered from. A page past the first is read off a held one, the first is the call itself. */
const runIdFor = async (
  ask: Ask,
  reading: Reading,
  call: Call,
): Promise<Result<string, Refusal>> => {
  const { page = 1 } = reading;
  if (page > 1) {
    const held = await heldRunOf(ask, call);
    if (held !== null) {
      return { ok: true, value: held.runId };
    }
    return refuse(
      'bad-arguments',
      `No run of this \`${ask.command}\` call is held, so there is no page ${String(page)} of it. Nothing was measured.`,
      'the same call without `page` measures it, and its answer names the `run_id` whose pages `run` shows',
    );
  }
  const started = call.runs.start({ ...ask, work: logged(ask, reading, call) });
  return started.ok ? { ok: true, value: started.value.runId } : started;
};

export const answerOfRun = async (
  ask: Ask,
  reading: Reading,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const { waitS, rows, page, text } = reading;
  const { runs, signal } = call;
  const runId = await runIdFor(ask, reading, call);
  if (!runId.ok) {
    return runId;
  }
  const run = await runs.read(runId.value, { waitMs: waitS * 1000, signal });
  return run.ok ? text(run.value, { rows, page }) : run;
};

/** For `z.custom`: what a command put into its own run comes back as the same object, only its type was lost on the way. */
export const isOwn = (held: unknown): boolean => typeof held === 'object' && held !== null;

/** The work threw and nobody ended it: a defect, told as one. */
export const throwDefect = ({ endedBy, result }: HeldRun): void => {
  if (result !== null && !result.ok && endedBy === null) {
    throw new Error('the work of a held run failed', { cause: result.error });
  }
};

/** What the work of a run answered, read back by the command's own `read`. Null = it has no answer. */
export const answeredOf = <End>(run: HeldRun, read: (held: unknown) => End): End | null => {
  throwDefect(run);
  return run.result?.ok === true ? read(run.result.value) : null;
};

const END_TEXT = {
  cancelled: 'CANCELLED',
  'out-of-time': 'OUT OF TIME',
  off: 'CUT SHORT, the program is stopping',
} as const satisfies Readonly<Record<NonNullable<HeldRun['endedBy']>, string>>;

const countText = ({ rows, left }: HeldRun, noun: string): string =>
  left === null
    ? `${String(rows.length)} ${noun} done, how many are left is not known yet`
    : `${String(rows.length)} of ${String(rows.length + left)} ${noun} done, ${String(left)} left`;

/** Null = the run has had its turn. */
export const queuedText = ({ runId, behind }: HeldRun): string | null =>
  behind === undefined
    ? null
    : `WAITS FOR ITS TURN behind ${String(behind)} runs, nothing of it is done yet. It starts by itself: \`run\` with \`run_id\` ${runId} waits for it and answers it, with \`cancel\` true it ends it`;

/** Null = the work came to its own end. Else how far it is and how the rest is had. `noun` is what a row is called. */
export const progressText = (run: HeldRun, noun: string): string | null => {
  const { runId, endedBy, result, steps } = run;
  const waits = queuedText(run);
  if (waits !== null) {
    return waits;
  }
  const done = steps.length === 0 ? '' : ` Done so far: ${steps.join('; ')}.`;
  if (endedBy !== null) {
    return `${END_TEXT[endedBy]}: ${countText(run, noun)}, and those are not measured.${done}`;
  }
  return result === null
    ? `NOT FINISHED: ${countText(run, noun)}.${done} The work goes on: \`run\` with \`run_id\` ${runId} answers the rest, with \`cancel\` true it ends it`
    : null;
};

/** The answer of a run that has nothing to show yet, or never will. */
export const emptyAnswer = (run: HeldRun, noun: string): Result<Answered, Refusal> => {
  const { runId, command, state, behind, endedBy, left } = run;
  if (endedBy === 'off') {
    return refuse('off', `\`${command}\` measured nothing: the program is stopping.`);
  }
  const text = progressText(run, noun);
  if (text === null) {
    throw new Error(`the run of ${command} ended with nothing to say`);
  }
  const working =
    behind === undefined
      ? 'The build itself is being read and measured first'
      : 'Its time limit starts with its work';
  const said = endedBy === null ? working : 'Nothing was measured by then';
  return {
    ok: true,
    value: {
      text: `${text}\n${said}`,
      data: {
        ...{ run_id: runId, command, state, ...(behind === undefined ? {} : { behind }) },
        ...{ done: run.rows.length, left, steps: run.steps },
      },
    },
  };
};
