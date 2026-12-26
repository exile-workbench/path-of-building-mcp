// Where a daemon runs from (S38 R10, R17): the installed copy's marker and the place file a running daemon writes into its data folder. The `/daemon-place` subpath, two processes of one copy read it, no HTTP client does.
import { z } from 'zod';
import type { SameType } from './common/type-equal.ts';

/** S38 R10: the file the pack writes at the root of an installed copy (scripts/pack/layout.mjs). */
export const INSTALL_MARKER = 'ew-install.json';

/**
 * The exit code of a daemon that ended itself for a restart (POST /restart, the Hub's restart): the overlay's
 * supervisor starts it again at once, never as a crash. 75 is sysexits' EX_TEMPFAIL, outside a stop's 0 and 1 and the
 * Windows faults' 0xC0000000 range.
 */
export const DAEMON_RESTART_EXIT_CODE = 75;

/** S38 R17: the file in the data folder that says which process holds it and which folder that daemon runs from. */
export const DAEMON_PLACE_FILE = 'daemon-place.json';

export type DaemonPlace = { readonly pid: number; readonly dir: string };

const daemonPlaceRaw = z.object({ pid: z.int().positive(), dir: z.string().min(1) }).readonly();
export const DaemonPlaceSchema: z.ZodType<DaemonPlace> = daemonPlaceRaw satisfies SameType<
  DaemonPlace,
  typeof daemonPlaceRaw
>;
