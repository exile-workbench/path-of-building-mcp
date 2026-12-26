// WorkerRow (S10 R1): one worker's row, today's WorkerStatus members plus the job kind and the running run's progress.
import { z } from 'zod';
import { GameSchema, type Game } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';

/** The last valid `progress` line of a child run: step n of m. */
export type WorkerProgress = { readonly n: number; readonly m: number };

/** Declared member by member, never on WorkerStatus: S10 step 19a makes WorkerStatus an alias of this row. */
export type WorkerRow = {
  readonly name: string;
  readonly game: Game | null;
  readonly enabled: boolean;
  readonly lastTick: number | null;
  readonly nextTick: number | null;
  readonly lastOutcome: 'changed' | 'unchanged' | 'yielded' | 'failed' | null;
  readonly consecutiveFailures: number;
  readonly standDownUntilMs: number | null;
  readonly degraded: boolean;
  readonly kind: 'in-process' | 'child';
  /** Always null for an in-process row, the running run's last valid line for a child row, null while none runs. */
  readonly progress: WorkerProgress | null;
  /** A job's own warning while it holds (review W3, amendment 11.12.2026): absent = none. Additive. */
  readonly warning?: string;
};

// Private: a schema off the barrel fails the barrel scan (index.test.ts), WorkerRowSchema's SameType checks it.
const workerProgressRaw = z.strictObject({ n: z.int().min(0), m: z.int().min(0) });

const workerRowRaw = z.strictObject({
  name: z.string(),
  game: GameSchema.nullable(),
  enabled: z.boolean(),
  lastTick: z.int().nullable(),
  nextTick: z.int().nullable(),
  lastOutcome: z.enum(['changed', 'unchanged', 'yielded', 'failed']).nullable(),
  consecutiveFailures: z.int(),
  standDownUntilMs: z.int().nullable(),
  degraded: z.boolean(),
  kind: z.enum(['in-process', 'child']),
  progress: workerProgressRaw.nullable(),
  warning: z.string().exactOptional(),
});
export const WorkerRowSchema: z.ZodType<WorkerRow> = workerRowRaw satisfies SameType<
  WorkerRow,
  typeof workerRowRaw
>;
