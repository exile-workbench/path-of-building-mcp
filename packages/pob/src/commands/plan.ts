// The command `plan` (S45 R1 to R10, D-S45-1): where passive points go, or the path to one passive, as a held run of S41. `cancel` ends the steps and the steps done are measured as one state (R9).
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { Basis } from '../answers/basis.ts';
import type { FileNote, PobBuild } from '../builds/build.ts';
import type { PassiveWord } from '../changes/change.ts';
import { word } from '../changes/words.ts';
import { isReasonOf } from '../measure/measure.ts';
import { BySchema } from '../measure/score.ts';
import { planOf } from '../plan/plan.ts';
import type { Plan, PlanAsked } from '../plan/plan.ts';
import { planText } from '../plan/plan-text.ts';
import { RunEnd } from '../runs/runs.ts';
import type { HeldRun, Runs } from '../runs/runs.ts';
import { buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { fileNoteRows, heldBuild, readNow } from './held-build.ts';
import {
  answerOfRun,
  answeredOf,
  emptyAnswer,
  isOwn,
  progressText,
  waitArgument,
} from './held-run.ts';
import type { RunText } from './held-run.ts';
import { answerOnBasis } from './measured-answer.ts';

const LIMIT = { ms: 900_000, from: 'start' } as const; // S41 R25
const MOST_POINTS = 15; // S41's list `passives` reaches no farther

/** What the work of a plan ends with: the plan, and what its numbers stand on. */
type PlanEnd = { readonly plan: Plan; readonly basis: Basis; readonly file: FileNote };

const endOf = (held: unknown): Result<PlanEnd, Refusal> =>
  z.custom<Result<PlanEnd, Refusal>>(isOwn).parse(held);

type Work = Parameters<Runs['start']>[0]['work'];

// Never leaves the run: a plan that ends on it is told as cancelled.
const CANCELLED = {
  code: 'not-applied',
  message: 'the run was ended by `cancel`',
} as const satisfies Refusal;

/**
 * S41's `measure` that stops the steps at a cancel (R9): from then on a list of candidates is refused, and one state, the
 * whole of the steps done, is still measured to its end.
 */
const stopsAtCancel = (
  measure: Call['measure'],
  run: { readonly signal: AbortSignal; readonly cancelled: () => boolean },
): Call['measure'] => {
  let wholeAfterCancel = 0;
  return async (ask) => {
    if (run.cancelled() && (ask.candidates.length > 1 || wholeAfterCancel > 0)) {
      return { ok: false, error: CANCELLED };
    }
    if (ask.candidates.length === 1) {
      wholeAfterCancel += run.cancelled() ? 1 : 0;
      return measure(ask);
    }
    try {
      const done = await measure({ ...ask, signal: AbortSignal.any([ask.signal, run.signal]) });
      // A list cut short by the cancel is no list to take the best of.
      return run.cancelled() ? { ok: false, error: CANCELLED } : done;
    } catch (e) {
      if (run.cancelled() && isReasonOf(run.signal, e)) {
        return { ok: false, error: CANCELLED };
      }
      throw e;
    }
  };
};

const workOf =
  (build: PobBuild, asked: PlanAsked, caller: Call): Work =>
  async ({ runId, signal, step, report }): Promise<Result<PlanEnd, Refusal>> => {
    // A cancel ends the steps, not the call: the steps done are still measured as one state. Out of time and off end all.
    const own = new AbortController();
    const isCancel = (): boolean =>
      signal.reason instanceof RunEnd && signal.reason.code === 'cancelled';
    const onEnd = (): void => {
      if (!isCancel()) {
        own.abort(signal.reason);
      }
    };
    signal.addEventListener('abort', onEnd, { once: true });
    try {
      const plain: Call = { ...caller, signal: own.signal, runId };
      const cancelled = (): boolean => signal.aborted && isCancel();
      const call: Call = { ...plain, measure: stopsAtCancel(plain.measure, { signal, cancelled }) };
      const spends = build.pointsAtLeast?.tree;
      const plan = await planOf(
        {
          ...{ call, build },
          ...(spends === undefined ? {} : { spends }),
          step: (text) => {
            report(text);
            step(text);
          },
        },
        asked,
      );
      if (!plan.ok) {
        return plan;
      }
      const read = await readNow(build, call);
      if (!read.ok) {
        return read;
      }
      const { basis, file } = read.value;
      return { ok: true, value: { plan: plan.value, basis, file } };
    } finally {
      signal.removeEventListener('abort', onEnd);
    }
  };

const stepsDone = ({ steps }: HeldRun): string =>
  `${String(steps.length)} ${steps.length === 1 ? 'step' : 'steps'}`;

/** A run with no plan to show yet, or none at all. */
const notYet = (run: HeldRun): Result<Answered, Refusal> => {
  const { runId, command: name, state, endedBy, left } = run;
  const text = progressText(run, 'steps');
  if (run.rows.length === 0 || endedBy === 'off' || text === null) {
    return emptyAnswer(run, 'steps');
  }
  const said =
    endedBy === null
      ? 'The whole plan is measured as one state once the steps are done'
      : 'The plan was not measured as one state';
  return {
    ok: true,
    value: {
      text: `${text}\n${said}`,
      data: { run_id: runId, command: name, state, done: run.rows.length, left, steps: run.steps },
    },
  };
};

/** A run of `plan` at any moment of it. */
export const planRunText: RunText = (run) => {
  const end = answeredOf(run, endOf);
  if (end === null || (!end.ok && run.endedBy !== null)) {
    return notYet(run);
  }
  if (!end.ok) {
    return end;
  }
  const { plan, basis, file } = end.value;
  const cancelled =
    run.endedBy === 'cancelled'
      ? [
          `CANCELLED by \`cancel\` after ${stepsDone(run)}: the plan above is what was done by then, measured as one state`,
        ]
      : [];
  return answerOnBasis([...cancelled, ...planText(plan), ...fileNoteRows(file)], {
    basis,
    more: '`try` with the `changes` of the plan tells everything it moved',
    data: {
      ...{ build_id: basis.build.id, run_id: run.runId, state: run.state, steps: run.steps },
      ...{ plan, file, basis },
    },
  });
};

type Given = {
  readonly points?: number | undefined;
  readonly to?: PassiveWord | undefined;
  readonly swap: number;
  readonly by?: PlanAsked['by'] | undefined;
  readonly weaponSet?: PlanAsked['weaponSet'] | undefined;
  readonly attribute?: PlanAsked['attribute'] | undefined;
  readonly small?: boolean | undefined;
};

/** The caller's words as `planOf` takes them: an absent word stays absent. */
const askedOf = ({ points, to, swap, by, weaponSet, attribute, small }: Given): PlanAsked => ({
  ...(points === undefined ? {} : { points }),
  ...(to === undefined ? {} : { to }),
  ...(swap === 0 ? {} : { swap }),
  ...(by === undefined ? {} : { by }),
  ...(weaponSet === undefined ? {} : { weaponSet }),
  ...(attribute === undefined ? {} : { attribute }),
  ...(small === undefined ? {} : { small }),
});

export const planCommand: Command = command({
  name: 'plan',
  purpose:
    'Plans passive points on one held build: use it for "I have 4 points, where do they go?" with `points`, or "how do I reach this keystone?" with `to`. It returns the whole plan measured as one state against the build as it is, with both ends of the main numbers and what breaks; the points it spends and the points left, and whether those rest on PoB\'s estimate or on what the character spends; then each step in order with its path node by node and its own score, or each node of the path with what it added. The steps are greedy, best score per point first, and their scores are never added up. A plan of many steps answers what is ready after `wait_s` with a `run_id` for `run`. It gives back no allocated passive unless `swap` allows it, spends no ascendancy point and changes no build.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    points: z
      .int()
      .min(1)
      .max(MOST_POINTS)
      .optional()
      .describe('How many passive points to spend, 1 to 15. Either this or `to`'),
    to: z
      .union([word(), z.int().nonnegative()])
      .optional()
      .describe(
        'The passive to reach, by its name or its id: the answer is the path to it, each node with what it adds. Either this or `points`',
      ),
    swap: z
      .int()
      .min(0)
      .max(MOST_POINTS)
      .default(0)
      .describe(
        'How many allocated points may be given back and spent again (a respec), with `points` only. 0 = none, the build keeps every passive it has',
      ),
    by: BySchema.optional(),
    weapon_set: z
      .union([z.literal(1), z.literal(2)])
      .optional()
      .describe('PoE2: the weapon set the points count for. Without it: both'),
    attribute: z
      .enum(['str', 'dex', 'int'])
      .optional()
      .describe(
        'PoE2: what the attribute passives on the paths give. Without it: what the build picked most',
      ),
    small: z
      .boolean()
      .optional()
      .describe('true = small passives too, not only notables and keystones'),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, points, to, swap, wait_s: waitS, weapon_set: weaponSet } = args;
    if ((points === undefined) === (to === undefined)) {
      return refuse(
        'bad-arguments',
        '`plan` takes exactly one of `points` and `to`. Nothing was measured.',
        '`points`: how many points to spend, 1 to 15; `to`: the name or id of the passive to reach',
      );
    }
    if (to !== undefined && swap > 0) {
      return refuse(
        'bad-arguments',
        '`swap` gives points back for `points` to spend, a path `to` a passive takes none back. Nothing was measured.',
        '`points` with `swap`, or `to` without it',
      );
    }
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    return answerOfRun(
      {
        ...{ command: 'plan', args, limit: LIMIT },
        work: workOf(build.value, askedOf({ ...args, weaponSet }), call),
      },
      { ...{ waitS, rows: 0, text: planRunText }, build: build.value, measuredOf: () => null },
      call,
    );
  },
});
