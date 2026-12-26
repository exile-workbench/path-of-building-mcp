// A plugin's identity sign-in (S48 R40 to R43): the list its `GET /v1/plugins/<name>/sign-in` answers, the answers of its
// `prepare` and `session` routes, the `session` body and the bus ask `plugin.<name>.sign-in`. Overlay main and a plugin
// share them; none holds a value but the `session` body, which no log line reads.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { isSessionIdForm } from '../trade/session-id.ts';
import { PLUGIN_NAME } from './manifest.ts';

/** R40: the most identities one plugin offers, as S27 R4 bounds its transports. */
const MAX_SIGN_INS = 8;

/** R43: the bus kind's last part, after `plugin.<name>.`. */
export const SIGN_IN_ASK = 'sign-in';

export type PluginSignInList = {
  readonly identities: readonly { readonly id: string; readonly title: string }[];
};

const identityId = z
  .string()
  .regex(PLUGIN_NAME)
  .refine((id) => id !== 'own', { error: 'not the daemon own identity' });

const signInListRaw = z.strictObject({
  identities: z
    .array(z.strictObject({ id: identityId, title: z.string().min(1).max(40) }))
    .max(MAX_SIGN_INS),
});
export const PluginSignInListSchema: z.ZodType<PluginSignInList> = signInListRaw satisfies SameType<
  PluginSignInList,
  typeof signInListRaw
>;

/** R41: the proxy every request of the window goes through and the account the sign-in must name, or why not now. */
export type PluginSignInPrepared =
  | { readonly ok: true; readonly proxyPort: number; readonly account: string }
  | { readonly ok: false; readonly why: string };

const why = z.string().min(1).max(300);

const preparedRaw = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    proxyPort: z.int().min(1).max(65535),
    account: z.string().min(1).max(64),
  }),
  z.strictObject({ ok: z.literal(false), why }),
]);
export const PluginSignInPreparedSchema: z.ZodType<PluginSignInPrepared> =
  preparedRaw satisfies SameType<PluginSignInPrepared, typeof preparedRaw>;

/** R42: the session cookie, of the form the site sets. @public a plugin's body type, outside knip's view. */
export type PluginSignInSession = { readonly value: string };

const sessionRaw = z.strictObject({
  value: z.string().refine(isSessionIdForm, { error: 'not a session cookie' }),
});
export const PluginSignInSessionSchema: z.ZodType<PluginSignInSession> =
  sessionRaw satisfies SameType<PluginSignInSession, typeof sessionRaw>;

/** R42: stored for the identity, or why not. */
export type PluginSignInSaved =
  { readonly ok: true } | { readonly ok: false; readonly why: string };

const savedRaw = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), why }),
]);
export const PluginSignInSavedSchema: z.ZodType<PluginSignInSaved> = savedRaw satisfies SameType<
  PluginSignInSaved,
  typeof savedRaw
>;

/** R43: the data of a `plugin.<name>.sign-in` frame. */
export const PluginSignInAskSchema: z.ZodType<{ readonly identity: string }> = z.strictObject({
  identity: identityId,
});
