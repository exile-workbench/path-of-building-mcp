// S32 R6, R7: the Hub page's pair message to the extension and the extension's answer, which never carries the token.
import { z } from 'zod';
import { DaemonTokenSchema } from '../common/daemon.ts';
import type { SameType } from '../common/type-equal.ts';

export type PairMessage = {
  readonly kind: 'pair';
  readonly token: string;
};

/** Why a pair message was refused (S32 R7); `storage-failed`: the browser refused the pending pairing's write. */
export type PairRefusal =
  'bad-message' | 'foreign-origin' | 'no-daemon' | 'token-refused' | 'timeout' | 'storage-failed';

export type PairAnswer =
  { readonly ok: true } | { readonly ok: false; readonly reason: PairRefusal };

const pairMessageRaw = z.strictObject({
  kind: z.literal('pair'),
  token: DaemonTokenSchema,
});
export const PairMessageSchema: z.ZodType<PairMessage> = pairMessageRaw satisfies SameType<
  PairMessage,
  typeof pairMessageRaw
>;

const pairAnswerRaw = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    reason: z.enum([
      'bad-message',
      'foreign-origin',
      'no-daemon',
      'token-refused',
      'timeout',
      'storage-failed',
    ]),
  }),
]);
export const PairAnswerSchema: z.ZodType<PairAnswer> = pairAnswerRaw satisfies SameType<
  PairAnswer,
  typeof pairAnswerRaw
>;
