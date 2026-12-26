// The Squire of PoE2 as the engine reads him (S40 R16a), a companion with gear of his own. His outputs are `Squire.<name>`, his items stand among the build's in slots named `Squire <slot>`.
import { z } from 'zod';

export type SquireFacts = {
  /** PoB's id of the item set that is his, worn or empty. Null = the build has none for him. */
  readonly itemSetId: number | null;
  /** The title of his item set. Null = the build gives him no gear of his own, so none of his numbers is measured. */
  readonly itemSet: string | null;
  /** The skill he was measured with, null with no gear or no skill. */
  readonly skill: string | null;
  /** Why he cannot use that skill, by PoB's words. Null = he can. */
  readonly disabled: string | null;
  /** The options PoB shows while he is the main skill: those his numbers read. Empty with no gear. */
  readonly read: readonly string[];
};

export const SquireFactsSchema: z.ZodType<SquireFacts> = z.object({
  itemSetId: z.number().nullable(),
  itemSet: z.string().nullable(),
  skill: z.string().nullable(),
  disabled: z.string().nullable(),
  read: z.array(z.string()),
});
