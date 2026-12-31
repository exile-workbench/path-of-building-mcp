// What a tried change left to say beside its numbers: why PoB did not take it, or what the engine saw while it made it. The types and their schemas.
import type { PobRefusalCode } from '@exile-workbench/contracts/pob';
import { z } from 'zod';

/**
 * Why PoB's rules take no change. The engine is sound after it, unlike after a refused load.
 * 'not-applied' = PoB did not hold the change after the rebuild: the row is not measured, never a zero.
 */
export type ChangeRefusal = {
  readonly code: Extract<
    PobRefusalCode,
    | 'bad-arguments'
    | 'unknown-option'
    | 'unknown-skill'
    | 'unknown-stage'
    | 'unknown-slot'
    | 'unknown-item'
    | 'unknown-passive'
    | 'unknown-gem'
    | 'unknown-rune'
    | 'name-shared'
    | 'choice-needed'
    | 'does-not-fit'
    | 'group-full'
    | 'not-applied'
    | 'too-many'
  >;
  readonly message: string;
  /** What to name instead: the closest ones, the choices, the supports of a full group. Absent when there is none. */
  readonly names?: readonly string[];
};

/** The first `stateChanges` of the changes of a `try` make the state the others are tried in: they hold before the others, which can take away what they changed. */
export type InState = { readonly stateChanges?: number };

/** A passive with the name a reader knows it by. */
export type NamedPassive = { readonly id: number; readonly name: string };

/** A line of something the changes touched. `of` is the name of that item, passive or gem. */
export type TouchedLine = { readonly of: string; readonly line: string };

/** A modifier of a touched line that counts only under a condition. */
export type ConditionalLine = TouchedLine & {
  /** PoB's name of the modifier, for example 'CritChance'. */
  readonly modifier: string;
  /** The condition in words. */
  readonly condition: string;
  /** The config and the build hold it true now. */
  readonly countsNow: boolean;
};

/** A part of the worn item that moved to the new one, or that the new one lacks. */
export type ItemPart = { readonly kind: 'anoint' | 'rune' | 'implicit'; readonly text: string };

/** What a change laid hands on. A slot leads to its item in the facts, a group by its position after the changes. */
export type Touched =
  | { readonly kind: 'slot'; readonly slot: string }
  | { readonly kind: 'passive'; readonly id: number }
  | { readonly kind: 'group'; readonly position: number }
  | { readonly kind: 'option'; readonly option: string }
  /** One of the four as a whole. */
  | { readonly kind: 'set'; readonly list: 'tree' | 'items' | 'skills' | 'config' };

/** What the engine saw while it made the changes: the reasons of a row stand on it. A list is empty when there is nothing to say. */
export type TryNotes = {
  /** Lines PoB did not understand. */
  readonly notRead: readonly TouchedLine[];
  /** Lines PoB read and has no modifier for. */
  readonly noModel: readonly TouchedLine[];
  readonly conditions: readonly ConditionalLine[];
  /** What `carry` placed on the new item: a line each, and each rune under its name, for PoB adds equal runes up. */
  readonly carried: readonly ItemPart[];
  /** The lines the replaced item has and the new one lacks. One that only shrank, as of three equal runes when two are left, stands here whole. */
  readonly leftBehind: readonly ItemPart[];
  /** In words: what was chosen because the caller left it open, and what a reader has to know of the state. */
  readonly assumed: readonly string[];
  /** The passives that went, with a removed one or with a jewel. */
  readonly removed: readonly NamedPassive[];
  /** The passives that were taken, null when none was. */
  readonly path: {
    readonly passives: readonly NamedPassive[];
    readonly points: number;
    /** What the character has left after it, below 0 when more is spent than it has. */
    readonly pointsSpare: number;
  } | null;
  readonly touched: readonly Touched[];
};

export const ChangeRefusalSchema: z.ZodType<ChangeRefusal> = z.strictObject({
  code: z.enum([
    'bad-arguments',
    'unknown-option',
    'unknown-skill',
    'unknown-stage',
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
  ]),
  message: z.string(),
  names: z.array(z.string()).exactOptional(),
});
const NamedPassiveSchema = z.strictObject({ id: z.number(), name: z.string() });
const touchedLine = { of: z.string(), line: z.string() } as const;
const ItemPartSchema = z.strictObject({
  kind: z.enum(['anoint', 'rune', 'implicit']),
  text: z.string(),
});
const TouchedSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('slot'), slot: z.string() }),
  z.strictObject({ kind: z.literal('passive'), id: z.number() }),
  z.strictObject({ kind: z.literal('group'), position: z.number() }),
  z.strictObject({ kind: z.literal('option'), option: z.string() }),
  z.strictObject({
    kind: z.literal('set'),
    list: z.enum(['tree', 'items', 'skills', 'config']),
  }),
]);

export const TryNotesSchema: z.ZodType<TryNotes> = z.strictObject({
  notRead: z.array(z.strictObject(touchedLine)),
  noModel: z.array(z.strictObject(touchedLine)),
  conditions: z.array(
    z.strictObject({
      ...touchedLine,
      modifier: z.string(),
      condition: z.string(),
      countsNow: z.boolean(),
    }),
  ),
  carried: z.array(ItemPartSchema),
  leftBehind: z.array(ItemPartSchema),
  assumed: z.array(z.string()),
  removed: z.array(NamedPassiveSchema),
  path: z
    .strictObject({
      passives: z.array(NamedPassiveSchema),
      points: z.number(),
      pointsSpare: z.number(),
    })
    .nullable(),
  touched: z.array(TouchedSchema),
});
