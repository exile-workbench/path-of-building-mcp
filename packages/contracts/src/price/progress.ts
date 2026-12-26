// PriceProgress (S21 R8): the bounded telemetry frame of a paid ask's progress, its ask id, its bus kind and the renderer event name.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { ProvisionalShownSchema, type ProvisionalShown } from './shared.ts';

/** The bus kind the price module publishes the frame under, as telemetry. */
export const PRICE_PROGRESS_KIND = 'price.progress';

/** The event overlay main broadcasts each frame under to the renderer. */
export const PRICE_PROGRESS_EVENT = 'MAIN->CLIENT::ew-price-progress';

const askIdRaw = z.string().regex(/^[0-9a-f]{16}$/u);
/** An ask id: 16 lower-case hex characters, new per send (the door draws 8 random bytes). */
export const AskIdSchema: z.ZodType<string> = askIdRaw satisfies SameType<string, typeof askIdRaw>;

export type PriceProgress = {
  readonly ask: string;
  readonly phase: 'searching' | 'fetching';
  readonly search: { readonly n: number; readonly of: number } | null;
  readonly wait: { readonly family: 'search' | 'fetch'; readonly ms: number } | null;
  readonly provisional: ProvisionalShown | null;
  /** The ask is partial (PriceAnswer.partial), so its provisional is too. */
  readonly partial?: true;
};

// S4's largest run: 10 identity searches, the held rolls' retry and its 2 currency sweeps (R11, R13, R48).
const searchN = z.int().min(1).max(13);

const priceProgressRaw = z.strictObject({
  ask: askIdRaw,
  phase: z.enum(['searching', 'fetching']),
  search: z
    .strictObject({ n: searchN, of: searchN })
    .refine((search) => search.n <= search.of, 'search.n is at most search.of')
    .nullable(),
  wait: z.strictObject({ family: z.enum(['search', 'fetch']), ms: z.int().min(0) }).nullable(),
  provisional: ProvisionalShownSchema.nullable(),
  partial: z.literal(true).exactOptional(),
});
export const PriceProgressSchema: z.ZodType<PriceProgress> = priceProgressRaw satisfies SameType<
  PriceProgress,
  typeof priceProgressRaw
>;
