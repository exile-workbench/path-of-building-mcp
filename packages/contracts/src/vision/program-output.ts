// The vision program's stdout (S39 "The program's contract"): one JSON object per line, the kind of a line is the member that names it: VISION_PROGRAM_ERRORS, VisionProgramLineSchema.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** Why the program ended without `done`, in the spec table's order. */
export const VISION_PROGRAM_ERRORS = [
  'not-in-front',
  'bad-picture',
  'no-english-ocr',
  'bad-args',
  'bad-image',
  'capture-failed',
  'reader-failed',
  'keep-failed',
] as const;

type VisionProgramError = (typeof VISION_PROGRAM_ERRORS)[number];

/** A rectangle in the game window's client pixels. */
export type VisionBox = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export type VisionWord = VisionBox & { readonly text: string };

/** One line of the reader, its words in reading order. */
export type VisionOcrLine = VisionBox & { readonly words: readonly VisionWord[] };

export type VisionProgramLine =
  | VisionOcrLine
  | { readonly done: true; readonly w: number; readonly h: number }
  | { readonly ready: true }
  | { readonly kept: true }
  | { readonly error: VisionProgramError; readonly detail: string };

const pixel = z.number().min(0);
const box = { x: pixel, y: pixel, w: pixel, h: pixel } as const;

const visionProgramLineRaw = z.union([
  z.strictObject({
    ...box,
    words: z.array(z.strictObject({ ...box, text: z.string() })).min(1),
  }),
  z.strictObject({ done: z.literal(true), w: z.int().min(1), h: z.int().min(1) }),
  z.strictObject({ ready: z.literal(true) }),
  z.strictObject({ kept: z.literal(true) }),
  z.strictObject({ error: z.enum(VISION_PROGRAM_ERRORS), detail: z.string() }),
]);
export const VisionProgramLineSchema: z.ZodType<VisionProgramLine> =
  visionProgramLineRaw satisfies SameType<VisionProgramLine, typeof visionProgramLineRaw>;
