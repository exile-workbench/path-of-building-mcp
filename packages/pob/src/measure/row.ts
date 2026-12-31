// A measured candidate as data: the one shape `try`, `rank` and every later command answer, plain JSON throughout.
import { z } from 'zod';
import type { AnswerValue } from '../answers/value.ts';
import { EngineChangeSchema } from '../engine/change-schema.ts';
import type { Change } from '../engine/protocol.ts';
import type { ItemPart, NamedPassive } from '../engine/try-notes.ts';

/** A number JSON can hold, or the word for one it cannot. */
export type RowNumber = number | 'infinite' | 'minus infinite';

type Ends = { readonly from: AnswerValue; readonly to: AnswerValue };

/** One stat of the table. `relative` is (to - from) / |from|, null where an end is no number, and always where the base is 0. */
export type Column = Ends & {
  readonly stat: string;
  readonly label: string;
  /** 0 = printed only, it is no part of the score. */
  readonly weight: number;
} & (
    | { readonly relative: RowNumber | null; readonly baseIsZero: false }
    | { readonly relative: null; readonly baseIsZero: true }
  );

/** One thing that got worse. An end is null where there is no such thing on that side, for example a skill that is gone. */
export type Loss = {
  readonly what: string;
  readonly from: AnswerValue | null;
  readonly to: AnswerValue | null;
} & (
  | {
      readonly breaks: true;
      readonly kind: 'requirement' | 'cost' | 'cap' | 'immunity' | 'limit' | 'skill';
    }
  | { readonly breaks: false; readonly kind: 'carried' | 'output' }
);

export type Gain = Ends & {
  readonly what: string;
  /** What the gain hangs on, and whether the numbers count it. */
  readonly condition: { readonly text: string; readonly countsNow: boolean } | null;
};

export type Wearable =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly missing: readonly {
        readonly what: 'level' | 'str' | 'dex' | 'int';
        readonly need: number;
        readonly have: number;
      }[];
    };

/** Why no output moved. */
export type Zero = {
  readonly code:
    | 'not-read'
    | 'no-model'
    | 'slot-gives-nothing'
    | 'at-cap'
    | 'condition-off'
    | 'requirement-met'
    | 'same-as-now'
    | 'option-not-read'
    | 'no-reason-found';
  readonly text: string;
};

/** What `lossesOf` fills of a row: what breaks and what is lost. */
export type LossParts = {
  /** What breaks first, then the rest in their order. */
  readonly losses: readonly Loss[];
  /** Every output that moved, sorted by name. */
  readonly moved: readonly (Ends & { readonly name: string })[];
  /** Null with no item in the changes. */
  readonly wearable: Wearable | null;
  /** What `carry` placed on the new item, each rune under its name. */
  readonly carried: readonly ItemPart[];
  readonly leftBehind: readonly ItemPart[];
};

/** What the reasons fill of a row: why it reads as it does. */
export type WhyParts = {
  readonly gains: readonly Gain[];
  /** The lines PoB did not read. */
  readonly notRead: readonly string[];
  /** Null when an output moved. */
  readonly zero: Zero | null;
  readonly assumed: readonly string[];
};

/** All that the comparing fills. The name, the changes, the marks, the columns and the score are the ranking's. */
export type RowParts = LossParts & WhyParts;

type Candidate = {
  readonly name: string;
  /** As it was measured. Empty when it was refused before the engine made it whole. */
  readonly changes: readonly Change[];
  readonly marks: readonly string[];
};

/** For an added passive: the way with its names, its cost and what the character has left. All three or none. */
export type PathParts =
  | {
      readonly path: readonly NamedPassive[];
      readonly points: number;
      readonly pointsSpare: number;
    }
  | NoPath;
type NoPath = { readonly path: null; readonly points: null; readonly pointsSpare: null };

/** A row in another state of the build: every end is read there, and what the state itself breaks is no loss of the row. */
export type StateRow = { readonly state: string } & Pick<
  Row,
  keyof WhyParts | 'status' | 'reason' | 'score' | 'columns' | 'losses' | 'wearable'
>;

/** A row with numbers. 'not-modelled' is never ranked and never called a zero. */
export type MeasuredRow = Candidate &
  RowParts &
  PathParts & {
    readonly reason: null;
    readonly columns: readonly Column[];
    /** Absent = no other state was asked for. */
    readonly inStates?: readonly StateRow[];
  } & (
    | {
        readonly status: 'measured';
        /** Null = a stat that `by` weighs could not be compared here, so it has no rank. */
        readonly score: RowNumber | null;
      }
    | { readonly status: 'not-modelled'; readonly score: null }
  );

/** A row without numbers: `reason` says why, and every other field is empty. */
export type UnmeasuredRow = Candidate &
  NoPath & {
    readonly status: 'refused' | 'not-measured';
    readonly reason: { readonly code: string; readonly message: string; readonly hint?: string };
    readonly score: null;
    readonly columns: readonly [];
    readonly losses: readonly [];
    readonly gains: readonly [];
    readonly moved: readonly [];
    readonly wearable: null;
    readonly carried: readonly [];
    readonly leftBehind: readonly [];
    readonly notRead: readonly [];
    readonly zero: null;
    readonly assumed: readonly [];
  };

/** Every field is there in every state, so a reader narrows by `status` and misses none. */
export type Row = MeasuredRow | UnmeasuredRow;

const ValueSchema: z.ZodType<AnswerValue> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('computed'),
    value: z.union([z.number(), z.string(), z.boolean()]),
  }),
  z.strictObject({ kind: z.literal('infinite') }),
  z.strictObject({ kind: z.literal('minus infinite') }),
  z.strictObject({ kind: z.literal('not computed here') }),
  z.strictObject({ kind: z.literal('not measured'), reason: z.string().min(1) }),
]);

const RowNumberSchema = z.union([z.number(), z.enum(['infinite', 'minus infinite'])]);

const texts = z.array(z.string());
const ends = { from: ValueSchema, to: ValueSchema } as const;
const endsOrNone = { from: ValueSchema.nullable(), to: ValueSchema.nullable() } as const;

const columnHead = { stat: z.string(), label: z.string(), ...ends, weight: z.number() } as const;
const ColumnSchema: z.ZodType<Column> = z.discriminatedUnion('baseIsZero', [
  z.strictObject({
    ...columnHead,
    relative: RowNumberSchema.nullable(),
    baseIsZero: z.literal(false),
  }),
  z.strictObject({ ...columnHead, relative: z.null(), baseIsZero: z.literal(true) }),
]);

const LossSchema: z.ZodType<Loss> = z.discriminatedUnion('breaks', [
  z.strictObject({
    breaks: z.literal(true),
    kind: z.enum(['requirement', 'cost', 'cap', 'immunity', 'limit', 'skill']),
    what: z.string(),
    ...endsOrNone,
  }),
  z.strictObject({
    breaks: z.literal(false),
    kind: z.enum(['carried', 'output']),
    what: z.string(),
    ...endsOrNone,
  }),
]);

const GainSchema: z.ZodType<Gain> = z.strictObject({
  what: z.string(),
  ...ends,
  condition: z.strictObject({ text: z.string(), countsNow: z.boolean() }).nullable(),
});

const MissingSchema = z.strictObject({
  what: z.enum(['level', 'str', 'dex', 'int']),
  need: z.number(),
  have: z.number(),
});
const WearableSchema: z.ZodType<Wearable> = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), missing: z.array(MissingSchema).min(1) }),
]);

const ZeroSchema: z.ZodType<Zero> = z.strictObject({
  code: z.enum([
    'not-read',
    'no-model',
    'slot-gives-nothing',
    'at-cap',
    'condition-off',
    'requirement-met',
    'same-as-now',
    'option-not-read',
    'no-reason-found',
  ]),
  text: z.string(),
});

const candidate = {
  name: z.string().min(1),
  changes: z.array(EngineChangeSchema),
  marks: texts,
} as const;
const withPath = {
  path: z.array(z.strictObject({ id: z.number(), name: z.string() })),
  points: z.number(),
  pointsSpare: z.number(),
} as const;
const noPath = { path: z.null(), points: z.null(), pointsSpare: z.null() } as const;

const parts = z.array(
  z.strictObject({ kind: z.enum(['anoint', 'rune', 'implicit']), text: z.string() }),
);
const ReasonSchema = z.strictObject({
  code: z.string().min(1),
  message: z.string().min(1),
  hint: z.string().min(1).exactOptional(),
});
const ofState = {
  columns: z.array(ColumnSchema),
  losses: z.array(LossSchema),
  gains: z.array(GainSchema),
  wearable: WearableSchema.nullable(),
  notRead: texts,
  zero: ZeroSchema.nullable(),
  assumed: texts,
} as const;
const StateRowSchema: z.ZodType<StateRow> = z.strictObject({
  ...ofState,
  state: z.string().min(1),
  status: z.enum(['measured', 'not-modelled', 'refused', 'not-measured']),
  reason: ReasonSchema.nullable(),
  score: RowNumberSchema.nullable(),
});
const measured = {
  ...candidate,
  ...ofState,
  reason: z.null(),
  moved: z.array(z.strictObject({ name: z.string(), ...ends })),
  carried: parts,
  leftBehind: parts,
  inStates: z.array(StateRowSchema).exactOptional(),
} as const;
const ranked = {
  ...measured,
  status: z.literal('measured'),
  score: RowNumberSchema.nullable(),
} as const;
const notModelled = { ...measured, status: z.literal('not-modelled'), score: z.null() } as const;

const MeasuredRowSchema: z.ZodType<MeasuredRow> = z.union([
  z.strictObject({ ...ranked, ...noPath }),
  z.strictObject({ ...ranked, ...withPath }),
  z.strictObject({ ...notModelled, ...noPath }),
  z.strictObject({ ...notModelled, ...withPath }),
]);

const none = z.tuple([]);
const UnmeasuredRowSchema: z.ZodType<UnmeasuredRow> = z.strictObject({
  ...candidate,
  ...noPath,
  status: z.enum(['refused', 'not-measured']),
  reason: ReasonSchema,
  score: z.null(),
  columns: none,
  losses: none,
  gains: none,
  moved: none,
  wearable: z.null(),
  carried: none,
  leftBehind: none,
  notRead: none,
  zero: z.null(),
  assumed: none,
});

export const RowSchema: z.ZodType<Row> = z.union([MeasuredRowSchema, UnmeasuredRowSchema]);
