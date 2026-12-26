// HubScreen (S14 HS1, R8): a screen a module registers for the Hub's nav, and GET /hub/screens' answer.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

export type HubGame = 'poe1' | 'poe2';

/** The nav groups, shown in this order. */
export const HUB_SECTIONS = ['sell', 'wealth', 'market', 'run'] as const;
export type HubSection = (typeof HUB_SECTIONS)[number];

export type HubScreen = {
  readonly id: string;
  readonly section: HubSection;
  readonly title: string;
  readonly games: readonly HubGame[];
  /** Why a game's page is empty, in plain words: the shell paints `no PoE1 data: <reason>` and mounts nothing. */
  readonly noData: Readonly<Partial<Record<HubGame, string>>>;
};

export type HubScreensAnswer = {
  readonly ok: true;
  readonly screens: readonly (HubScreen & { readonly module: string })[];
};

const game = z.enum(['poe1', 'poe2']);
const note = z.string().min(1).max(40);

const screenFields = {
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/u),
  section: z.enum(HUB_SECTIONS),
  title: z.string().min(1).max(40),
  games: z.array(game).min(1).max(2),
  noData: z.strictObject({ poe1: note.exactOptional(), poe2: note.exactOptional() }),
} as const;

// Games distinct, and every noData key one of the screen's games.
const coherent = (screen: {
  readonly games: readonly HubGame[];
  readonly noData: Readonly<Partial<Record<HubGame, string>>>;
}): boolean =>
  new Set(screen.games).size === screen.games.length &&
  game.options.every((key) => screen.noData[key] === undefined || screen.games.includes(key));

const coherence = (): { error: string; path: string[] } => ({
  error: 'games repeat, or a noData key is not one of the games',
  path: ['games'],
});

const hubScreenRaw = z.strictObject(screenFields).refine(coherent, coherence());
export const HubScreenSchema: z.ZodType<HubScreen> = hubScreenRaw satisfies SameType<
  HubScreen,
  typeof hubScreenRaw
>;

const registeredRaw = z
  .strictObject({ ...screenFields, module: z.string().min(1) })
  .refine(coherent, coherence());

const hubScreensAnswerRaw = z.strictObject({
  ok: z.literal(true),
  screens: z.array(registeredRaw),
});
export const HubScreensAnswerSchema: z.ZodType<HubScreensAnswer> =
  hubScreensAnswerRaw satisfies SameType<HubScreensAnswer, typeof hubScreensAnswerRaw>;
