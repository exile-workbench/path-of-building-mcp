// BankIdentitiesAnswer: the strict answer of GET /bank/identities, the local modules' rows and each bank identity with its last verdict and its own BankStatus.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { BankStatusSchema, type BankStatus } from './status.ts';

export type BankIdentitiesAnswer = {
  readonly modules: readonly {
    readonly name: string;
    readonly state: 'ready' | 'failed' | 'off';
    /** The broken rule or why the module is off, never a value or a caught message. */
    readonly error: string | null;
    readonly identities: number;
  }[];
  /** The default identity first. No cookie, contact or exit address is a member. */
  readonly identities: readonly {
    readonly id: string;
    readonly exit: 'direct' | 'proxied';
    /** The local module that handed the identity, null for the daemon's own. */
    readonly module: string | null;
    /** Always null since 26.12.2026: the guard whose verdict it was is gone; a contract only grows (TS-MOD-27). */
    readonly verdict: 'allow' | 'refuse' | 'unreadable' | null;
    readonly bank: BankStatus;
    /** Only when its module says it cannot send now; absent = it can. */
    readonly ready?: false;
  }[];
};

const bankIdentitiesAnswerRaw = z.strictObject({
  modules: z.array(
    z.strictObject({
      name: z.string(),
      state: z.enum(['ready', 'failed', 'off']),
      error: z.string().nullable(),
      identities: z.int().min(0),
    }),
  ),
  identities: z.array(
    z.strictObject({
      id: z.string(),
      exit: z.enum(['direct', 'proxied']),
      module: z.string().nullable(),
      verdict: z.enum(['allow', 'refuse', 'unreadable']).nullable(),
      bank: BankStatusSchema,
      ready: z.literal(false).exactOptional(),
    }),
  ),
});
export const BankIdentitiesAnswerSchema: z.ZodType<BankIdentitiesAnswer> =
  bankIdentitiesAnswerRaw satisfies SameType<BankIdentitiesAnswer, typeof bankIdentitiesAnswerRaw>;
