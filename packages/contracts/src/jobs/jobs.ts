// The job routes' contracts (S10 R20, R21, R22): the run row, the job view and answer, the runs query and answer,
// the run body and the run and stop answers.
import { z } from 'zod';
import { GameSchema, type Game } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { WorkerRowSchema, type WorkerProgress, type WorkerRow } from './worker-row.ts';

/** One ended child run, the `job_runs` columns in camelCase (S10 data). */
export type JobRunRow = {
  readonly id: number;
  readonly job: string;
  readonly game: Game | null;
  readonly trigger: 'schedule' | 'catch-up' | 'run-now';
  /** Null when the child never started. */
  readonly pid: number | null;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly outcome: 'changed' | 'failed' | 'yielded';
  /** Null when the runner killed the child or it never started. */
  readonly exitCode: number | null;
  /** Null when the child exited on its own. */
  readonly stoppedBy: 'owner' | 'timeout' | 'shutdown' | 'game' | null;
  /** Why the start failed, else null. */
  readonly error: string | null;
  readonly progress: WorkerProgress | null;
  /** The last stderr lines, `\n`-joined, '' with none. */
  readonly logTail: string;
};

export type JobView = {
  readonly status: WorkerRow;
  readonly owner: string;
  readonly last: JobRunRow | null;
};

export type JobsAnswer = { readonly ok: true; readonly jobs: readonly JobView[] };

/** The parsed querystring of GET /jobs/:name/runs: limit 1..100 (default 20), before an id. */
export type JobRunsQuery = { readonly limit: number; readonly before?: number };

export type JobRunsAnswer = { readonly ok: true; readonly runs: readonly JobRunRow[] };

export type JobRunBody = { readonly force?: boolean };

export type JobRunAnswer = { readonly ok: true; readonly run: 'started' };

export type JobStopAnswer = { readonly ok: true };

// The progress shape of worker-row.ts, private as there: JobRunRowSchema's SameType checks it.
const progressRaw = z.strictObject({ n: z.int().min(0), m: z.int().min(0) });

const jobRunRowRaw = z.strictObject({
  id: z.int(),
  job: z.string(),
  game: GameSchema.nullable(),
  trigger: z.enum(['schedule', 'catch-up', 'run-now']),
  pid: z.int().nullable(),
  startedAt: z.int(),
  endedAt: z.int(),
  outcome: z.enum(['changed', 'failed', 'yielded']),
  exitCode: z.int().nullable(),
  stoppedBy: z.enum(['owner', 'timeout', 'shutdown', 'game']).nullable(),
  error: z.string().nullable(),
  progress: progressRaw.nullable(),
  logTail: z.string(),
});
export const JobRunRowSchema: z.ZodType<JobRunRow> = jobRunRowRaw satisfies SameType<
  JobRunRow,
  typeof jobRunRowRaw
>;

const jobViewRaw = z.strictObject({
  status: WorkerRowSchema,
  owner: z.string(),
  last: JobRunRowSchema.nullable(),
});
export const JobViewSchema: z.ZodType<JobView> = jobViewRaw satisfies SameType<
  JobView,
  typeof jobViewRaw
>;

const jobsAnswerRaw = z.strictObject({ ok: z.literal(true), jobs: z.array(JobViewSchema) });
export const JobsAnswerSchema: z.ZodType<JobsAnswer> = jobsAnswerRaw satisfies SameType<
  JobsAnswer,
  typeof jobsAnswerRaw
>;

// A querystring arrives as strings: both members are coerced, an unknown key is refused.
const jobRunsQueryRaw = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.coerce.number().int().min(1).exactOptional(),
});
export const JobRunsQuerySchema: z.ZodType<JobRunsQuery> = jobRunsQueryRaw satisfies SameType<
  JobRunsQuery,
  typeof jobRunsQueryRaw
>;

const jobRunsAnswerRaw = z.strictObject({ ok: z.literal(true), runs: z.array(JobRunRowSchema) });
export const JobRunsAnswerSchema: z.ZodType<JobRunsAnswer> = jobRunsAnswerRaw satisfies SameType<
  JobRunsAnswer,
  typeof jobRunsAnswerRaw
>;

const jobRunBodyRaw = z.strictObject({ force: z.boolean().exactOptional() });
export const JobRunBodySchema: z.ZodType<JobRunBody> = jobRunBodyRaw satisfies SameType<
  JobRunBody,
  typeof jobRunBodyRaw
>;

const jobRunAnswerRaw = z.strictObject({ ok: z.literal(true), run: z.literal('started') });
export const JobRunAnswerSchema: z.ZodType<JobRunAnswer> = jobRunAnswerRaw satisfies SameType<
  JobRunAnswer,
  typeof jobRunAnswerRaw
>;

const jobStopAnswerRaw = z.strictObject({ ok: z.literal(true) });
export const JobStopAnswerSchema: z.ZodType<JobStopAnswer> = jobStopAnswerRaw satisfies SameType<
  JobStopAnswer,
  typeof jobStopAnswerRaw
>;
