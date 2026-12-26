// The daemon's token and its loopback origin (S7 R5, S14 R12, S32 R7 R8): the one definition of each shape, read by the bus auth frame, the extension's pair message, its stored pairing and its daemon client.
import { z } from 'zod';
import type { SameType } from './type-equal.ts';

/** The daemon's token: 64 lower-case hex (S7 R5). */
const daemonTokenRaw = z.string().regex(/^[0-9a-f]{64}$/u);
export const DaemonTokenSchema: z.ZodType<string> = daemonTokenRaw satisfies SameType<
  string,
  typeof daemonTokenRaw
>;

/** The daemon's origin as a client may call it: `http://127.0.0.1:<port>`, nothing else (S32 R7, R8). */
const daemonOriginRaw = z.string().regex(/^http:\/\/127\.0\.0\.1:\d{1,5}$/u);
export const DaemonOriginSchema: z.ZodType<string> = daemonOriginRaw satisfies SameType<
  string,
  typeof daemonOriginRaw
>;
