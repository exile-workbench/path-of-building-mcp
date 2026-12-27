// POST /vision/read: the cursor in client pixels in, a priced item, a priced list or a "not sure" with its reason out.
import { z } from 'zod';
import { ChaosSchema, DivineSchema, type Chaos, type Divine } from '../common/amounts.ts';
import { GameSchema, type Game } from '../common/ids.ts';
import type { SameType } from '../common/type-equal.ts';
import { boundedItemText } from '../price/request.ts';
import { StackSchema, type Stack } from '../price/shared.ts';
import type { VisionBox } from './program-output.ts';

/** The cursor is in client pixels of the game window; it may lie outside of it. */
export type VisionRequest = {
  readonly game: Game;
  readonly cursor: { readonly x: number; readonly y: number };
};

const visionRequestRaw = z.strictObject({
  game: GameSchema,
  cursor: z.strictObject({ x: z.int(), y: z.int() }),
});
export const VisionRequestSchema: z.ZodType<VisionRequest> = visionRequestRaw satisfies SameType<
  VisionRequest,
  typeof visionRequestRaw
>;

/** Why nothing is priced: what the rule refused, what the program refused, then the module's own. */
const NOT_SURE_REASONS = [
  'no-card',
  'two-cards',
  'name-hidden',
  'name-cut',
  'base-differs',
  'rare-or-magic',
  'not-known',
  'no-list',
  'not-in-front',
  'bad-picture',
  'no-english-ocr',
  'reader-failed',
  'timed-out',
  'replaced',
  'off',
] as const;

export type VisionNotSureReason = (typeof NOT_SURE_REASONS)[number];

/** The price of one unit of the name, poe.ninja's, or the trade site's for a gem poe.ninja has no line of; `exalted` in PoE2 only; `stack` the row's count and its total in chaos. */
export type VisionPrice = {
  readonly chaos: Chaos;
  readonly divine: Divine;
  readonly exalted?: number;
  readonly stack?: Stack;
};

/** A name the rule accepted. `why` is set exactly when there is no price and none is waited for, `score` the match's 0-100. */
export type VisionNamed = {
  readonly name: string;
  readonly score: number;
  readonly price: VisionPrice | null;
  readonly why: string | null;
  readonly warnings: readonly string[];
  /** The item text `POST /price` prices it by, only while that price is waited for. */
  readonly ask?: string;
  /** A skill gem or an uncut gem whose level the screen did not say: its price is the least over all levels. */
  readonly floor?: true;
};

/** One row of the list where it stands on the screen; `item` null = `?`, its name is not certain. With an `item` a null `count` is one nobody could read: the price is for one. */
export type VisionRow = {
  readonly text: string;
  readonly box: VisionBox;
  readonly count: number | null;
  readonly level: number | null;
  readonly item: VisionNamed | null;
  /** With no `item`: the game's own text names no single item, `Unique Ring` or `5x Random Currency`. */
  readonly noItem?: true;
};

/** The dearest priced row; with a `?` in the list it is only the best of the rows read. */
type VisionBest = {
  readonly row: number;
  readonly mark: 'best' | 'best of the rows read';
};

export type VisionAnswer =
  | (VisionNamed & { readonly kind: 'item'; readonly game: Game; readonly read: string })
  | {
      readonly kind: 'list';
      readonly game: Game;
      readonly rows: readonly VisionRow[];
      /** False when a place between the rows was not read, or the panel may be scrolled; absent = nobody says, so not whole. */
      readonly isWhole?: boolean;
      /** How many rows the panel shows that nobody read: they stand in no row here. Absent = none known of. */
      readonly missing?: number;
      readonly best: VisionBest | null;
      /** How many rows have no price, the `?` rows and those of no single item included. */
      readonly unpriced: number;
    }
  | {
      readonly kind: 'not-sure';
      readonly game: Game;
      readonly reason: VisionNotSureReason;
      readonly text: string;
      /** The text read in the name's place ("read, not known"), null when there is none. */
      readonly read: string | null;
    };

/** The most rows one answer holds: the panel shows about ten. */
export const MAX_VISION_ROWS = 40;

const named = {
  name: z.string().min(1),
  score: z.number().min(0).max(100),
  price: z
    .strictObject({
      chaos: ChaosSchema,
      divine: DivineSchema,
      exalted: z.number().min(0).exactOptional(),
      stack: StackSchema.exactOptional(),
    })
    .nullable(),
  why: z.string().nullable(),
  warnings: z.array(z.string()),
  ask: boundedItemText.min(1).exactOptional(),
  floor: z.literal(true).exactOptional(),
} as const;

const boxRaw = z.strictObject({
  x: z.number(),
  y: z.number(),
  w: z.number().min(0),
  h: z.number().min(0),
});

const visionAnswerRaw = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('item'), game: GameSchema, read: z.string(), ...named }),
  z.strictObject({
    kind: z.literal('list'),
    game: GameSchema,
    rows: z
      .array(
        z.strictObject({
          text: z.string(),
          box: boxRaw,
          count: z.int().min(0).nullable(),
          level: z.int().min(0).nullable(),
          item: z.strictObject(named).nullable(),
          noItem: z.literal(true).exactOptional(),
        }),
      )
      .min(1)
      .max(MAX_VISION_ROWS),
    isWhole: z.boolean().exactOptional(),
    missing: z.int().min(1).exactOptional(),
    best: z
      .strictObject({
        row: z.int().min(0),
        mark: z.enum(['best', 'best of the rows read']),
      })
      .nullable(),
    unpriced: z.int().min(0),
  }),
  z.strictObject({
    kind: z.literal('not-sure'),
    game: GameSchema,
    reason: z.enum(NOT_SURE_REASONS),
    text: z.string().min(1),
    read: z.string().nullable(),
  }),
]);
export const VisionAnswerSchema: z.ZodType<VisionAnswer> = visionAnswerRaw satisfies SameType<
  VisionAnswer,
  typeof visionAnswerRaw
>;
