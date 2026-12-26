// GET /pob/commands and POST /pob/run (S40 R22, R23, S41 R27): the one command list, a command with its arguments, and the answer or the refusal with its code.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { JsonObject } from '../hub/bus.ts';

/**
 * R23: POST /pob/run's body limit, the one bound on the size of `args`: the route sets it as its bodyLimit, and the
 * command's own schema bounds each argument.
 */
export const MAX_POB_RUN_REQUEST_BYTES = 12_582_912;

/**
 * A command's name, here and in the runs of GET /pob/status: a kebab word, or a plugin's `<plugin>_<name>` (S48 R24).
 * Built-ins and plugin names hold no `_`, so the one `_` splits it; MCP's `pob_<name>` and the Claude API's tool name
 * (`^[a-zA-Z0-9_-]{1,128}$`) take it as it is.
 */
export const commandName: z.ZodString = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:_[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?$/u);

/** S48 R24: whether a plugin's `<plugin>_<name>` is a name the command list and POST /pob/run take. */
export const isCommandName = (name: string): boolean => commandName.safeParse(name).success;

/** One command: its name, one sentence of purpose and the JSON schema of its arguments. */
export type PobCommand = {
  readonly name: string;
  readonly purpose: string;
  readonly args: JsonObject;
};

type PobCommandsAnswer = { readonly commands: readonly PobCommand[] };

const pobCommandsAnswerRaw = z.strictObject({
  commands: z.array(
    z.strictObject({
      name: commandName,
      purpose: z.string().min(1),
      args: z.record(z.string(), z.unknown()),
    }),
  ),
});
export const PobCommandsAnswerSchema: z.ZodType<PobCommandsAnswer> =
  pobCommandsAnswerRaw satisfies SameType<PobCommandsAnswer, typeof pobCommandsAnswerRaw>;

/** `args` is open here: the daemon parses it with the named command's own schema and answers `bad-arguments`. */
export type PobRunRequest = { readonly command: string; readonly args: JsonObject };

const pobRunRequestRaw = z.strictObject({
  command: commandName,
  args: z.record(z.string().max(64), z.unknown()),
});
export const PobRunRequestSchema: z.ZodType<PobRunRequest> = pobRunRequestRaw satisfies SameType<
  PobRunRequest,
  typeof pobRunRequestRaw
>;

/** S40 R22, S41 R27, S43 R52: why a command gave no answer. */
const REFUSAL_CODES = [
  'unknown-command',
  'bad-arguments',
  'unknown-build',
  'bad-build',
  'unknown-option',
  'unknown-skill',
  'unknown-stage',
  'file-unreadable',
  'engine-died',
  'engine-timeout',
  'off',
  'unknown-slot',
  'unknown-item',
  'unknown-passive',
  'unknown-gem',
  'unknown-rune',
  'name-shared',
  'choice-needed',
  'does-not-fit',
  'group-full',
  'not-applied',
  'too-many',
  'unknown-run',
  'control-moved',
  'base-differs',
  'unknown-handle',
  'busy',
  'daemon-refused',
  'bad-import',
  'link-unknown',
  'needs-browser',
  'not-found',
  'site-wait',
  'site-down',
  'not-a-build',
  'file-exists',
  'own-file',
  'outside-folder',
  'file-changed',
  'save-failed',
  'slot-not-searchable',
  'no-rates',
  'line-not-mapped',
  'market-refused',
] as const;

export type PobRefusalCode = (typeof REFUSAL_CODES)[number];

/** `data` holds the facts of `text`, null when there are none; `hint` is the right value, absent when none exists. */
export type PobRunAnswer =
  | { readonly ok: true; readonly text: string; readonly data: unknown }
  | {
      readonly ok: false;
      readonly code: PobRefusalCode;
      readonly message: string;
      readonly hint?: string;
    };

// JSON prints Infinity and NaN as null, which R14 forbids: such a value is refused, never sent as null.
const isJson = (data: unknown): boolean => z.json().safeParse(data).success;

const pobRunAnswerRaw = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    text: z.string().min(1),
    data: z.unknown().refine(isJson, 'data is not a JSON value'),
  }),
  z.strictObject({
    ok: z.literal(false),
    code: z.enum(REFUSAL_CODES),
    message: z.string().min(1),
    hint: z.string().min(1).exactOptional(),
  }),
]);
export const PobRunAnswerSchema: z.ZodType<PobRunAnswer> = pobRunAnswerRaw satisfies SameType<
  PobRunAnswer,
  typeof pobRunAnswerRaw
>;
