// DaemonUnavailable (S16 R34, amended 09.12.2026): overlay main's 502 when its daemon is not running, the daemon's state as a typed member so the panel draws starting, restarting or failed without reading the sentence in `error`.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** The daemon's state as main's supervisor sees it: a first start or retry, a crash being healed, or down for good. */
export type DaemonDown = {
  readonly state: 'starting' | 'restarting' | 'failed';
  /** Whole seconds since this start or restart began; 0 for failed. */
  readonly elapsedSec: number;
  /** The restart's attempt and its bound, set only while restarting. */
  readonly attempt: number | null;
  readonly of: number | null;
};

const count = z.int().min(1).max(100);
const daemonDownRaw = z.strictObject({
  state: z.enum(['starting', 'restarting', 'failed']),
  elapsedSec: z.int().min(0),
  attempt: count.nullable(),
  of: count.nullable(),
});
export const DaemonDownSchema: z.ZodType<DaemonDown> = daemonDownRaw satisfies SameType<
  DaemonDown,
  typeof daemonDownRaw
>;

/** Main's 502 body: the old `{ ok: false, error }` with the typed state beside it. */
export type DaemonUnavailable = {
  readonly ok: false;
  /** What happened and what to do, in the user's words. */
  readonly error: string;
  /** The cause (exit code, the daemon log's last line with profile paths hidden), for a copyable second line. */
  readonly detail: string | null;
  readonly daemon: DaemonDown;
};

const daemonUnavailableRaw = z.strictObject({
  ok: z.literal(false),
  error: z.string(),
  detail: z.string().nullable(),
  daemon: daemonDownRaw,
});
export const DaemonUnavailableSchema: z.ZodType<DaemonUnavailable> =
  daemonUnavailableRaw satisfies SameType<DaemonUnavailable, typeof daemonUnavailableRaw>;
