// The Squire of PoE2 as the engine reads him, a companion with gear of his own. His outputs are `Squire.<name>`, his items stand among the build's in slots named `Squire <slot>`.
import { z } from 'zod';

/** An attribute of his and its parts: the level and quality of his gem, the gems in it, his gear, and what else gives or increases it. */
type SquireAttribute = {
  readonly total: number;
  readonly from: {
    readonly gem: number;
    readonly socketed: number;
    readonly gear: number;
    readonly rest: number;
  };
};

type SquireAttributes = {
  readonly str: SquireAttribute;
  readonly dex: SquireAttribute;
  readonly int: SquireAttribute;
};

/** A need of an item he wears that he does not meet. */
export type SquireUnmet = {
  readonly slot: string;
  readonly what: 'level' | 'str' | 'dex' | 'int';
  readonly need: number;
  readonly have: number;
};

type SkillDamage = { readonly skill: string; readonly damage: number };

/** What was chosen for a build that does not say which of his skills is the main one: the one with the most damage. */
export type HisSkill = SkillDamage & { readonly others: readonly SkillDamage[] };

export type SquireFacts = {
  /** PoB's id of the item set that is his, worn or empty. Null = the build has none for him. */
  readonly itemSetId: number | null;
  /** The title of his item set. Null = the build gives him no gear of his own, so none of his numbers is measured. */
  readonly itemSet: string | null;
  /** The skill he was measured with, null with no gear or no skill. */
  readonly skill: string | null;
  /** Null with no gear, as his attributes: PoB would count the player's on him. */
  readonly level: number | null;
  readonly attributes: SquireAttributes | null;
  /** What he wears without the level or the attribute for it. PoB counts it all the same. */
  readonly unmet: readonly SquireUnmet[];
  /** Why he cannot use that skill, by PoB's words. Null = he can. */
  readonly disabled: string | null;
  /** His skill with the most damage, while the measured one has none and he has another that does. */
  readonly stronger: SkillDamage | null;
  /** The Rage counted for him and the most he can have. Null = nothing of his gives any. */
  readonly rage: { readonly now: number; readonly most: number } | null;
  /** The options PoB shows while he is the main skill: those his numbers read. Empty with no gear. */
  readonly read: readonly string[];
};

const AttributeSchema = z.object({
  total: z.number(),
  from: z.object({
    ...{ gem: z.number(), socketed: z.number() },
    ...{ gear: z.number(), rest: z.number() },
  }),
});

const UnmetSchema = z.object({
  slot: z.string(),
  what: z.enum(['level', 'str', 'dex', 'int']),
  ...{ need: z.number(), have: z.number() },
});

const skillDamage = { skill: z.string(), damage: z.number() } as const;

export const HisSkillSchema: z.ZodType<HisSkill> = z.object({
  ...skillDamage,
  others: z.array(z.object(skillDamage)),
});

export const SquireFactsSchema: z.ZodType<SquireFacts> = z.object({
  itemSetId: z.number().nullable(),
  itemSet: z.string().nullable(),
  skill: z.string().nullable(),
  level: z.number().nullable(),
  attributes: z
    .object({ str: AttributeSchema, dex: AttributeSchema, int: AttributeSchema })
    .nullable(),
  unmet: z.array(UnmetSchema),
  disabled: z.string().nullable(),
  stronger: z.object(skillDamage).nullable(),
  rage: z.object({ now: z.number(), most: z.number() }).nullable(),
  read: z.array(z.string()),
});
