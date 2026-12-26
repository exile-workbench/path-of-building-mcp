// The logs contracts of the Hub's Logs screen (S15a R11): the level words, one parsed log line, the lines query and answer, the days answer.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** pino's levels by word, least severe first: the one order a level minimum compares by (R14, R15). */
export const LOG_LEVEL_WORDS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

export type LogLevelWord = (typeof LOG_LEVEL_WORDS)[number];

/** One readable line of a daemon day file. */
export type LogLine = {
  /** The line's byte offset in its file. */
  readonly offset: number;
  readonly time: number;
  readonly level: LogLevelWord;
  /** The line's `module` member, else its `part`, else null. */
  readonly module: string | null;
  readonly msg: string | null;
  /** Every other member as `key=value`, in the line's order, joined by one space. */
  readonly rest: string;
};

/** The parsed querystring of GET /hub/data/logs/lines: n 1..2000 (default 500), level a minimum (default info). */
export type LogsQuery = {
  readonly day?: string;
  readonly level: LogLevelWord;
  readonly contains?: string;
  readonly n: number;
};

export type LogsAnswer = {
  readonly ok: true;
  /** The day read, null when no day file exists. */
  readonly day: string | null;
  /** The matches, oldest first. */
  readonly lines: readonly LogLine[];
  readonly scannedBytes: number;
  /** True only when the byte cap stopped the scan before the file's start with fewer than n matches. */
  readonly truncated: boolean;
  readonly unreadable: number;
};

export type LogDaysAnswer = { readonly ok: true; readonly days: readonly string[] };

const levelRaw = z.enum(LOG_LEVEL_WORDS);

const logLineRaw = z.strictObject({
  offset: z.int().min(0),
  time: z.number(),
  level: levelRaw,
  module: z.string().nullable(),
  msg: z.string().nullable(),
  rest: z.string(),
});
export const LogLineSchema: z.ZodType<LogLine> = logLineRaw satisfies SameType<
  LogLine,
  typeof logLineRaw
>;

// A querystring arrives as strings: n is coerced, an unknown key is refused, day is a UTC day only.
const logsQueryRaw = z.strictObject({
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .exactOptional(),
  level: levelRaw.default('info'),
  contains: z.string().min(1).max(200).exactOptional(),
  n: z.coerce.number().int().min(1).max(2000).default(500),
});
export const LogsQuerySchema: z.ZodType<LogsQuery> = logsQueryRaw satisfies SameType<
  LogsQuery,
  typeof logsQueryRaw
>;

const logsAnswerRaw = z.strictObject({
  ok: z.literal(true),
  day: z.string().nullable(),
  lines: z.array(LogLineSchema),
  scannedBytes: z.int().min(0),
  truncated: z.boolean(),
  unreadable: z.int().min(0),
});
export const LogsAnswerSchema: z.ZodType<LogsAnswer> = logsAnswerRaw satisfies SameType<
  LogsAnswer,
  typeof logsAnswerRaw
>;

const logDaysAnswerRaw = z.strictObject({ ok: z.literal(true), days: z.array(z.string()) });
export const LogDaysAnswerSchema: z.ZodType<LogDaysAnswer> = logDaysAnswerRaw satisfies SameType<
  LogDaysAnswer,
  typeof logDaysAnswerRaw
>;
