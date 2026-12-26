// BankStatus and BankIncidentV1 (S1 R20): the bank's strict part of GET /status, S2's names and content.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { FamilySchema, PrioritySchema, type Family, type Priority } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';

/** The most incidents a status carries (the last 86400000 ms, newest first). */
export const MAX_BANK_INCIDENTS = 50;

export type BankWindow = {
  readonly max: number;
  readonly periodSec: number;
  readonly used: number;
  readonly rule: string;
  readonly backgroundMax: number;
};

export type BankFamilyStatus = {
  readonly windows: readonly BankWindow[];
  readonly queued: number;
  readonly gatedMs: number;
  readonly spend: Readonly<Record<string, number>>;
  readonly tooManyRequests: number;
  readonly foreignSpend: number;
  readonly nextSlotMs: number;
};

export type BankIncidentV1 = {
  readonly tsMs: number;
  readonly kind: '429' | 'restricted';
  readonly family: Family;
  readonly origin: string;
  readonly gateSec: number;
  readonly strikes: number;
  readonly traceId: string;
};

/** S2 R35, R36: what the bank's stop on invalid answers holds for one identity. */
type BankStops = {
  /** R35: closed until the identity's session is saved again. */
  readonly refused: readonly { readonly family: Family; readonly origin: string }[];
  /** R36: paused, `leftMs` until it sends again. */
  readonly paused: readonly {
    readonly family: Family;
    readonly priority: Priority;
    readonly leftMs: number;
  }[];
};

export type BankStatus = {
  readonly identity: string;
  readonly families: Partial<Readonly<Record<Family, BankFamilyStatus>>>;
  readonly backgroundSearches: {
    readonly max: 8;
    readonly periodSec: 3600;
    readonly used: number;
    /** R34: the slots kept for another origin (shop-watch); a search of any other origin is refused at used + reserved = max. */
    readonly reserved: number;
    /** Until a search of an origin the reserve does not keep may run again, 0 while open. */
    readonly resetMs: number;
  };
  readonly incidents: readonly BankIncidentV1[];
  readonly persisted: {
    readonly lastStoredMs: number | null;
    readonly consecutiveFailures: number;
  };
  /** Always `not-running` and null since 26.12.2026: the guard of the old service is gone; a contract only grows (TS-MOD-27). */
  readonly guard: {
    readonly verdict: 'allow' | 'refuse' | 'unreadable' | 'not-running';
    readonly atMs: number | null;
  };
  /** S2 R35, R36: absent from a bank that keeps no stops. */
  readonly stops?: BankStops | undefined;
};

const bankWindowSchema = z.strictObject({
  max: z.int(),
  periodSec: z.int(),
  used: z.int(),
  rule: z.string(),
  backgroundMax: z.int(),
});

const bankFamilyStatusRaw = z.strictObject({
  windows: z.array(bankWindowSchema),
  queued: z.int(),
  gatedMs: z.int(),
  spend: z.record(z.string(), z.int()),
  tooManyRequests: z.int(),
  foreignSpend: z.int(),
  nextSlotMs: z.int(),
});
export const BankFamilyStatusSchema: z.ZodType<BankFamilyStatus> =
  bankFamilyStatusRaw satisfies SameType<BankFamilyStatus, typeof bankFamilyStatusRaw>;

const bankIncidentV1Raw = z.strictObject({
  tsMs: z.int(),
  kind: z.enum(['429', 'restricted']),
  family: FamilySchema,
  origin: z.string(),
  gateSec: z.number(),
  strikes: z.int(),
  traceId: z.string(),
});
export const BankIncidentV1Schema: z.ZodType<BankIncidentV1> = bankIncidentV1Raw satisfies SameType<
  BankIncidentV1,
  typeof bankIncidentV1Raw
>;

const bankStatusRaw = z.strictObject({
  identity: z.string(),
  families: z.partialRecord(FamilySchema, BankFamilyStatusSchema),
  backgroundSearches: z.strictObject({
    max: z.literal(8),
    periodSec: z.literal(3600),
    used: z.int(),
    reserved: z.int(),
    resetMs: z.int(),
  }),
  incidents: z
    .array(BankIncidentV1Schema)
    .max(MAX_BANK_INCIDENTS)
    .refine((list) => list.every((entry, i) => i === 0 || entry.tsMs <= (list[i - 1]?.tsMs ?? 0)), {
      message: 'incidents are newest first: tsMs never increases',
    }),
  persisted: z.strictObject({ lastStoredMs: z.int().nullable(), consecutiveFailures: z.int() }),
  guard: z.strictObject({
    verdict: z.enum(['allow', 'refuse', 'unreadable', 'not-running']),
    atMs: z.int().nullable(),
  }),
  stops: z
    .strictObject({
      refused: z.array(z.strictObject({ family: FamilySchema, origin: z.string() })),
      paused: z.array(
        z.strictObject({ family: FamilySchema, priority: PrioritySchema, leftMs: z.int() }),
      ),
    })
    .optional(),
});
export const BankStatusSchema: z.ZodType<BankStatus> = bankStatusRaw satisfies SameType<
  BankStatus,
  typeof bankStatusRaw
>;

/** Parses a bank status part: the value or a ContractViolation, never a throw. */
export const parseBankStatus = (raw: unknown): Result<BankStatus, ContractViolation> =>
  parseWith(BankStatusSchema, 'BankStatus', raw);

/** Parses one bank incident: the value or a ContractViolation, never a throw. */
export const parseBankIncidentV1 = (raw: unknown): Result<BankIncidentV1, ContractViolation> =>
  parseWith(BankIncidentV1Schema, 'BankIncidentV1', raw);
