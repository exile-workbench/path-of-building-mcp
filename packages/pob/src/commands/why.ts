// The command `why` (S44 R18 to R25): what makes one number of a held build, or what moved it between two states. The explanation is single requests, the worth of its sources a held run behind it.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { valueText } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import { ChangesSchema } from '../changes/change.ts';
import type { ConfigOption } from '../engine/protocol.ts';
import type { HeldRun, Runs } from '../runs/runs.ts';
import { endOf, explanationOf, figureOf } from '../why/explain.ts';
import type { ExplainedEnd } from '../why/explain.ts';
import { formulasOf } from '../why/formulas.ts';
import { MEASURED_AT_MOST, MEASURED_BY_DEFAULT, WORTH_RUN_MS } from '../why/limits.ts';
import { pickWorth, wornItems, worthOf } from '../why/worth.ts';
import type { Removable } from '../why/worth.ts';
import { configOptions } from './ask-engine.ts';
import { itemIdsOf } from './candidates.ts';
import { buildIdArgument, command } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { twoGames } from './compare.ts';
import { heldBuild } from './held-build.ts';
import { answerOfRun, waitArgument } from './held-run.ts';
import { pageArgument } from './pages.ts';
import { changesOf } from './rank-text.ts';
import { againstBuild, withChanges } from './why-moved.ts';
import { headOf, readingOf, refusedOutput } from './why-reading.ts';
import { notMeasured, whyAnswer, whyRunText } from './why-text.ts';
import type { WhyHead, WorthEnd } from './why-text.ts';

const LIMIT = { ms: WORTH_RUN_MS, from: 'first-row' } as const; // R18

/** Why no difference of this number can be told in percent, null when one can. */
const unmeasurable = ({ label, value }: ExplainedEnd): string | null =>
  value.kind === 'computed' && typeof value.value === 'number' && value.value !== 0
    ? null
    : `Nothing was measured: ${label} is ${valueText(value)} here, and a difference needs a number that is not 0 to start from`;

type Work = Parameters<Runs['start']>[0]['work'];

const worthWork =
  (build: PobBuild, { head, picked, options }: Picked, call: Call): Work =>
  async ({ runId, signal, open, expectRows, report }): Promise<WorthEnd> => {
    open(head);
    expectRows(picked.length);
    let recordNotes: readonly string[] = [];
    const done = await worthOf(
      picked,
      async (ask) => {
        const measured = await call.measure({ ...ask, build });
        recordNotes = measured.ok ? measured.value.recordNotes : [];
        return measured;
      },
      {
        ...{ build, options, signal, runId },
        ...{ by: head.answer.numbers.output, onRow: report },
      },
    );
    return done.ok ? { ok: true, value: { worth: done.value, recordNotes } } : done;
  };

type Picked = {
  readonly head: WhyHead;
  readonly picked: readonly Removable[];
  readonly options: readonly ConfigOption[];
};

type Alone = {
  readonly build: PobBuild;
  readonly output: string;
  readonly count: number;
  readonly waitS: number;
  readonly page: number | undefined;
};

/** What tells one run of `why` from another: a page and a wait are only how it is read. */
const runArgs = ({ build, output, count }: Alone): Readonly<Record<string, unknown>> => ({
  build_id: build.id,
  output,
  measure_top: count,
});

/** A later page of a run that is done is read off it: measured again, its rows could stand in another order (R22). */
const doneRun = async (asked: Alone, { runs, signal }: Call): Promise<HeldRun | null> => {
  const { page = 1, count } = asked;
  const key = JSON.stringify(runArgs(asked));
  const ended = runs
    .live()
    .filter(({ command: name, state }) => name === 'why' && state === 'finished');
  for (const { runId } of page === 1 || count === 0 ? [] : ended) {
    const run = await runs.read(runId, { waitMs: 0, signal });
    if (run.ok && JSON.stringify(run.value.args) === key) {
      return run.value;
    }
  }
  return null;
};

/** The worth of the picked sources behind the explanation, which is there whatever the run does (R18). */
const withWorth = async (
  asked: Alone,
  ready: Picked,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const { build, waitS, page } = asked;
  const { head } = ready;
  const done = await answerOfRun(
    {
      ...{ command: 'why', args: runArgs(asked), limit: LIMIT },
      work: worthWork(build, ready, call),
    },
    {
      ...{ waitS, rows: 0, build, measuredOf: changesOf },
      text: (run, show) => whyRunText(page)({ ...run, head }, show),
    },
    call,
  );
  return !done.ok && done.error.code === 'busy'
    ? whyAnswer(head, { page, notes: [notMeasured(done.error)] })
    : done;
};

const NOT_KNOWN =
  'How much any single thing gives is not known here, so the worn items were taken in turn';

const alone = async (asked: Alone, call: Call): Promise<Result<Answered, Refusal>> => {
  const { build, output, count, page } = asked;
  const held = await doneRun(asked, call);
  if (held !== null) {
    return whyRunText(page)(held, { rows: 0 });
  }
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const table = formulasOf(build.game);
  const reading = await readingOf(build, { asked: output, table }, call);
  if (!reading.ok) {
    return reading;
  }
  const figure = figureOf(output, build.game, reading.value);
  if (figure === null) {
    return refusedOutput(output, reading.value);
  }
  const end = endOf(figure, reading.value, { table, options: options.value });
  const answer = explanationOf(end);
  const { facts } = reading.value;
  const made = await headOf(build, { answer, facts }, call);
  if (!made.ok || count === 0) {
    return made.ok ? whyAnswer(made.value, { page }) : made;
  }
  const reason = unmeasurable(end);
  if (reason !== null) {
    return whyAnswer(made.value, { page, notes: [reason] });
  }
  const worn = wornItems(facts, answer.output);
  const picked = pickWorth({ sources: answer.sources, worn }, count);
  if (picked.length === 0) {
    const notes = ['Nothing was measured: none of the things behind it can be taken off'];
    return whyAnswer(made.value, { page, notes });
  }
  const isKnown = answer.sources.some(({ part, feeds }) => part !== null || feeds.length > 0);
  const head = { ...made.value, notes: isKnown ? [] : [NOT_KNOWN] };
  return withWorth(asked, { head, picked, options: options.value }, call);
};

export const whyCommand: Command = command({
  name: 'why',
  purpose:
    'Explains one number of a held build: use it for "where does my life come from", "why did the damage drop when I took this off" and "why does this ring change nothing". It returns the formula with flat, increased and more apart, every item, passive, gem and option behind it, and the number measured without the biggest of them. With `changes` or `against_id` it returns only what moved the number, or the reason it stands still. It says how far the formula is proven. A long measurement answers what is ready with a `run_id` for `run`. It suggests nothing to buy.',
  args: z
    .strictObject({
      build_id: buildIdArgument(),
      output: z
        .string()
        .min(1)
        .max(100)
        .describe(
          'The output by the exact name Path of Building gives it, as `stats` prints it, for example Life, FireResist or CritChance, or `damage`: the figure of the main skill that `stats` prints first. A wrong name is answered with the closest three',
        ),
      changes: ChangesSchema.optional().describe(
        'Explains what these changes do to the number, as `try` takes them. The build stays as it is. Not together with `against_id`',
      ),
      against_id: buildIdArgument()
        .optional()
        .describe(
          'The id of another held build of the same game, the earlier one: explains what moved the number from that build to `build_id`',
        ),
      measure_top: z
        .int()
        .min(0)
        .max(MEASURED_AT_MOST)
        .optional()
        .describe(
          `How many of the biggest things behind the number are really taken off and measured, ${String(MEASURED_BY_DEFAULT)} when absent. 0 = none, the quickest answer. With \`changes\` or \`against_id\` nothing is measured so`,
        ),
      wait_s: waitArgument(),
      page: pageArgument(),
    })
    .refine((args) => args.changes === undefined || args.against_id === undefined, {
      error: '`changes` and `against_id` are two ways to a second state, give one of them',
    })
    .refine(
      (args) =>
        (args.changes === undefined && args.against_id === undefined) ||
        (args.measure_top ?? 0) === 0,
      {
        error: '`measure_top` above 0 goes with neither `changes` nor `against_id`',
      },
    ),
  run: async (args, call) => {
    const { build_id: id, output, changes, against_id: againstId, wait_s: waitS, page } = args;
    if (changes !== undefined) {
      const release = call.items.pin(itemIdsOf(changes, call.items));
      try {
        return await withChanges({ id, changes, output, page }, call);
      } finally {
        release();
      }
    }
    const held = await heldBuild(id, call);
    if (!held.ok) {
      return held;
    }
    const build = held.value;
    if (againstId === undefined) {
      const count = args.measure_top ?? MEASURED_BY_DEFAULT;
      return alone({ build, output, count, waitS, page }, call);
    }
    const other = await heldBuild(againstId, call);
    if (!other.ok) {
      return other;
    }
    return other.value.game === build.game
      ? againstBuild({ before: other.value, after: build }, { output, page }, call)
      : twoGames(build, other.value);
  },
});
