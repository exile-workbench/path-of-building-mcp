// What a user sets of Path of Building in any host: the folder a game's Path of Building lists its builds in, and the most engines.
import { z } from 'zod';

const MAX_ENGINES = 16;

/** 'auto' = the processors, the memory and the game decide alone. */
export const MaxEnginesSchema: z.ZodType<number | 'auto'> = z.union([
  z.literal('auto'),
  z.int().min(1).max(MAX_ENGINES),
]);

/** Empty, or a path on a drive letter: no share and nothing relative. */
export const BuildsFolderSchema: z.ZodType<string> = z
  .string()
  .max(260)
  .regex(/^(?:[A-Za-z]:[\\/].*)?$/u, 'an absolute path on a drive letter, or empty');
