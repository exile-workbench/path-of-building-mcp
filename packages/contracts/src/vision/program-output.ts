// The vision program's stdout: one JSON object per line, the kind of a line is the member that names it: VISION_PROGRAM_ERRORS, VisionProgramLineSchema.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** Why the program ended without `done`. */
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

/** One row's parchment: its first line and its height, in client pixels. */
export type VisionBand = Pick<VisionBox, 'y' | 'h'>;

export type VisionWord = VisionBox & { readonly text: string };

/** One line of the reader, its words in reading order. `panel`: a line of the reward panel's place in a PoE2 window, read once more enlarged. */
export type VisionOcrLine = VisionBox & {
  readonly words: readonly VisionWord[];
  readonly panel?: true;
};

export type VisionProgramLine =
  | VisionOcrLine
  | {
      readonly done: true;
      readonly w: number;
      readonly h: number;
      /** The rows of PoE2's open reward panel by their parchment, read or not; absent = none seen. */
      readonly rows?: readonly VisionBand[];
    }
  | { readonly ready: true }
  | { readonly kept: true }
  | { readonly error: VisionProgramError; readonly detail: string };

const pixel = z.number().min(0);
const box = { x: pixel, y: pixel, w: pixel, h: pixel } as const;

const visionProgramLineRaw = z.union([
  z.strictObject({
    ...box,
    words: z.array(z.strictObject({ ...box, text: z.string() })).min(1),
    panel: z.literal(true).exactOptional(),
  }),
  z.strictObject({
    done: z.literal(true),
    w: z.int().min(1),
    h: z.int().min(1),
    rows: z.array(z.strictObject({ y: pixel, h: pixel })).exactOptional(),
  }),
  z.strictObject({ ready: z.literal(true) }),
  z.strictObject({ kept: z.literal(true) }),
  z.strictObject({ error: z.enum(VISION_PROGRAM_ERRORS), detail: z.string() }),
]);
export const VisionProgramLineSchema: z.ZodType<VisionProgramLine> =
  visionProgramLineRaw satisfies SameType<VisionProgramLine, typeof visionProgramLineRaw>;
