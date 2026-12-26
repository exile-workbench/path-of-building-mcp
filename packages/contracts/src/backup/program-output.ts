// The backup program's output contract (S9 R44): `progress n/m` lines on stdout, JSON log lines on stderr, a `backup.<reason>` event on exit 2.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** One stdout line of the program: `n` of `m` steps finished. */
export type ProgressLine = { readonly n: number; readonly m: number };

/** One stderr line of the program. Members of the event beside the four are allowed. */
export type BackupLogLine = {
  readonly level: 30 | 40 | 50;
  readonly time: number;
  readonly event: string;
  readonly msg: string;
  readonly [member: string]: unknown;
};

/** The events of an exit-2 run: the program did not run. */
export const BACKUP_REASONS = [
  'backup.bad_args',
  'backup.bad_target',
  'backup.target_unavailable',
  'backup.locked',
  'backup.no_source',
  'backup.full',
] as const;

export type BackupReason = (typeof BACKUP_REASONS)[number];

const PROGRESS = /^progress (\d+)\/(\d+)$/;

/** Parses one stdout line, null unless it is exactly `progress n/m` with safe integers and `n <= m`. */
export const parseProgressLine = (line: string): ProgressLine | null => {
  const match = PROGRESS.exec(line);
  if (match === null) {
    return null;
  }
  const n = Number(match[1]);
  const m = Number(match[2]);
  return Number.isSafeInteger(n) && Number.isSafeInteger(m) && n <= m ? { n, m } : null;
};

const backupLogLineRaw = z.looseObject({
  level: z.union([z.literal(30), z.literal(40), z.literal(50)]),
  time: z.int(),
  event: z.string().regex(/^backup\.[a-z_]+$/),
  msg: z.string(),
});
export const BackupLogLineSchema: z.ZodType<BackupLogLine> = backupLogLineRaw satisfies SameType<
  BackupLogLine,
  typeof backupLogLineRaw
>;
