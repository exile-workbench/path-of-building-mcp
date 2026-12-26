// The fields several kinds of a change share in the caller's words.
import { z } from 'zod';

export const MAX_CONFIG_TEXT = 20_000;

export type GemStateWords = {
  readonly level?: number;
  readonly quality?: number;
  readonly on?: boolean;
};

export const word = (): z.ZodString => z.string().min(1).max(200);

export const skill = (): z.ZodString =>
  word().describe(
    'The name of an active skill, or its id like #2.1 where two share a name. `show` with part `skills` prints both',
  );

/** How many of the fields are there. */
export const given = (...fields: readonly unknown[]): number =>
  fields.filter((field) => field !== undefined).length;

/** The state of a gem, each part open. */
export const gemState = (): {
  readonly level: z.ZodExactOptional<z.ZodInt>;
  readonly quality: z.ZodExactOptional<z.ZodInt>;
  readonly on: z.ZodExactOptional<z.ZodBoolean>;
} => ({
  level: z.int().min(1).max(40).exactOptional(),
  quality: z.int().min(0).max(100).exactOptional(),
  on: z.boolean().exactOptional().describe('false = the gem is there and switched off'),
});
