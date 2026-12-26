// StoreHealth (S1 R19, X32): S5's health() snapshot plus S1's path, size and reachability, the store part of GET /status.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

export type StoreHealth = {
  readonly writable: boolean;
  readonly lastWriteError: string | null;
  readonly queued: number;
  readonly rejected: number;
  readonly refusedOps: number;
  readonly tornTails: number;
  readonly unreadableLines: number;
  readonly longReads: number;
  readonly meta: {
    readonly stored: number;
    readonly failed: number;
    readonly lastError: string | null;
  };
  readonly cleanStart: boolean;
  readonly quickCheck: 'pending' | 'ok' | 'failed' | 'skipped';
  readonly path: string;
  readonly bytes: number;
  readonly reachable: boolean;
  readonly checkedAtMs: number;
  readonly error: string | null;
};

const storeHealthRaw = z.strictObject({
  writable: z.boolean(),
  lastWriteError: z.string().nullable(),
  queued: z.int(),
  rejected: z.int(),
  refusedOps: z.int(),
  tornTails: z.int(),
  unreadableLines: z.int(),
  longReads: z.int(),
  meta: z.strictObject({
    stored: z.int(),
    failed: z.int(),
    lastError: z.string().nullable(),
  }),
  cleanStart: z.boolean(),
  quickCheck: z.enum(['pending', 'ok', 'failed', 'skipped']),
  path: z.string(),
  bytes: z.int(),
  reachable: z.boolean(),
  checkedAtMs: z.int(),
  error: z.string().nullable(),
});
export const StoreHealthSchema: z.ZodType<StoreHealth> = storeHealthRaw satisfies SameType<
  StoreHealth,
  typeof storeHealthRaw
>;

/** Parses a store part: the value or a ContractViolation, never a throw. */
export const parseStoreHealth = (raw: unknown): Result<StoreHealth, ContractViolation> =>
  parseWith(StoreHealthSchema, 'StoreHealth', raw);
