// POST /v1/agent/item/filters (S34 R24): the strict ask (an item's mod lines by kind) and the answer (trade filters per mod).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, type Game } from '../common/ids.ts';
import type { PriceRefusalReason } from '../price/refusal.ts';
import type { PartialView } from './partial.ts';
import { AgentBuildSchema, AgentPurposeSchema, agentLabel } from './search.ts';

type Ctx = z.core.$RefinementCtx;

/** The mod kinds each game's tables map, as the contract fixtures pin them (PoE1 has no scourge id). */
export const AGENT_ITEM_KINDS: {
  readonly poe1: readonly ['implicit', 'explicit', 'enchant', 'crafted', 'fractured'];
  readonly poe2: readonly [
    'implicit',
    'explicit',
    'enchant',
    'rune',
    'fractured',
    'desecrated',
    'crafted',
    'mutated',
  ];
} = {
  poe1: ['implicit', 'explicit', 'enchant', 'crafted', 'fractured'],
  poe2: [
    'implicit',
    'explicit',
    'enchant',
    'rune',
    'fractured',
    'desecrated',
    'crafted',
    'mutated',
  ],
} as const;

export type AgentItemKind =
  (typeof AGENT_ITEM_KINDS.poe1)[number] | (typeof AGENT_ITEM_KINDS.poe2)[number];

const LABEL = 500;
const MAX_MODS_PER_KIND = 64;
const MAX_LINES_PER_MOD = 16;
const MAX_MOD_TEXT = 4000;

/** A mod is its lines; a multi-line mod travels as one entry. */
const modsOfKind = z
  .array(z.array(z.string()).min(1).max(MAX_LINES_PER_MOD))
  .max(MAX_MODS_PER_KIND)
  .exactOptional();

type AgentItemMods = Partial<Readonly<Record<AgentItemKind, readonly (readonly string[])[]>>>;

const modsRaw = z.strictObject({
  implicit: modsOfKind,
  explicit: modsOfKind,
  enchant: modsOfKind,
  crafted: modsOfKind,
  fractured: modsOfKind,
  rune: modsOfKind,
  desecrated: modsOfKind,
  mutated: modsOfKind,
});

export type AgentItemFiltersRequest = {
  readonly rarity: 'normal' | 'magic' | 'rare' | 'unique';
  readonly category?: string;
  readonly baseType?: string;
  readonly name?: string;
  /** The item is read as a corrupted one: a corrupted unique's constant rolls are sent, so they answer with no `hidden`. */
  readonly corrupted?: boolean;
  readonly mods: AgentItemMods;
  readonly purpose: string;
  readonly build?: string | null;
  readonly game?: Game;
};

const agentItemFiltersRequestShape = {
  rarity: z.enum(['normal', 'magic', 'rare', 'unique']),
  category: agentLabel(LABEL).exactOptional(),
  baseType: agentLabel(LABEL).exactOptional(),
  name: agentLabel(LABEL).exactOptional(),
  corrupted: z.boolean().exactOptional(),
  mods: modsRaw,
  purpose: AgentPurposeSchema,
  build: AgentBuildSchema.exactOptional(),
  game: GameSchema.exactOptional(),
} as const;

/** A kind the ask's game does not map is refused at its member; all mod text together stays within 4000 characters. */
const checkMods = (request: AgentItemFiltersRequest, ctx: Ctx): void => {
  const kinds: readonly string[] = AGENT_ITEM_KINDS[request.game ?? 'poe1'];
  let text = 0;
  for (const [kind, mods] of Object.entries(request.mods)) {
    if (!kinds.includes(kind)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mods', kind],
        message: `unknown kind "${kind}"`,
      });
    }
    text += mods.flat().reduce((sum, line) => sum + line.length, 0);
  }
  if (text > MAX_MOD_TEXT) {
    ctx.addIssue({
      code: 'custom',
      path: ['mods'],
      message: `mod text over ${String(MAX_MOD_TEXT)} characters`,
    });
  }
};

const agentItemFiltersRequestRaw = z
  .strictObject(agentItemFiltersRequestShape)
  .superRefine(checkMods);
export const AgentItemFiltersRequestSchema: z.ZodType<AgentItemFiltersRequest> =
  agentItemFiltersRequestRaw satisfies SameType<
    AgentItemFiltersRequest,
    typeof agentItemFiltersRequestRaw
  >;

export type AgentItemFiltersRequestPartial = PartialView<AgentItemFiltersRequest>;

const agentItemFiltersRequestPartialRaw = z.strictObject(agentItemFiltersRequestShape).partial();
export const AgentItemFiltersRequestPartialSchema: z.ZodType<AgentItemFiltersRequestPartial> =
  agentItemFiltersRequestPartialRaw satisfies SameType<
    AgentItemFiltersRequestPartial,
    typeof agentItemFiltersRequestPartialRaw
  >;

/** One trade filter: `value` empty where the roll is no bound, an option rides inside the id (`id|option`). */
export type AgentItemFilter = {
  readonly id: string;
  readonly value: { readonly min?: number; readonly max?: number };
};

/** The `tag` of a pseudo total: the pipeline's sum over several lines (EE2's and APT's `FilterTag.Pseudo`). */
export const AGENT_PSEUDO_TAG = 'pseudo' as const;

/** One mod with the filters it maps to; `roll` absent where the mod has no single roll. */
export type AgentItemStat = {
  readonly lines: readonly string[];
  readonly filters: readonly AgentItemFilter[];
  readonly roll?: number | null;
  readonly kind: AgentItemKind;
  readonly tag?: string;
  /**
   * Present = the price check does not send this filter: EE2's or APT's hide reason, or `unsearched`; a consumer
   * building a search from this answer skips hidden stats unless the user chose them. One exception, the user's
   * decision of 10.12.2026: the old PoB client's "ask for this copy" searches keep a timeless jewel's seed (id
   * `explicit.pseudo_timeless_jewel_<name>`, hidden `unsearched`) at min = max = its roll, the seed being the jewel's
   * identity; every other hidden stat stays out.
   */
  readonly hidden?: string;
};

const kindRaw = z.enum([...AGENT_ITEM_KINDS.poe1, ...AGENT_ITEM_KINDS.poe2]);

const agentItemStatRaw = z.strictObject({
  lines: z.array(z.string()).min(1),
  filters: z.array(
    z.strictObject({
      id: z.string().min(1),
      value: z.strictObject({ min: z.number().exactOptional(), max: z.number().exactOptional() }),
    }),
  ),
  roll: z.number().nullable().exactOptional(),
  kind: kindRaw,
  tag: z.string().exactOptional(),
  hidden: z.string().exactOptional(),
});

/**
 * The price build's own refusal codes (`PriceRefusalReason`) for a line it names: no stat for it, or no trade id. A
 * code the build renames is `never` here and fails to compile.
 */
type LineRefusal<C extends string> = Extract<PriceRefusalReason, C>;
const LINE_REFUSALS: readonly [LineRefusal<'unmapped-lines'>, LineRefusal<'no-trade-id'>] = [
  'unmapped-lines',
  'no-trade-id',
] as const;

/**
 * (S34 R24, amended 11.12.2026): why a line maps to no stat. `unrevealed` = a veiled mod not yet revealed
 * (PoE2's `Desecrated Prefix`/`Suffix`, PoE1's `Veiled Prefix`/`Suffix`; its stat is unknown); `unmapped-lines`,
 * `no-trade-id` = the build's refusal naming the line, passed through; `not-searched` = the item read, yet no stat the
 * answer carries holds the line; `read-limit` = the door's bound on reads per ask ended before the line was read.
 */
const AGENT_UNMAPPED_REASONS: readonly [
  'unrevealed',
  ...typeof LINE_REFUSALS,
  'not-searched',
  'read-limit',
] = ['unrevealed', ...LINE_REFUSALS, 'not-searched', 'read-limit'] as const;

type AgentUnmappedReason = (typeof AGENT_UNMAPPED_REASONS)[number];

/** A line no stat holds; `reason` is additive (TS-MOD-27): an answer recorded before it has none. */
type AgentUnmappedLine = {
  readonly line: string;
  readonly kind: AgentItemKind;
  readonly reason?: AgentUnmappedReason;
};

export type AgentItemFiltersAnswer = {
  readonly ok: true;
  readonly game?: 'poe2';
  readonly stats: readonly AgentItemStat[];
  readonly unmapped: readonly AgentUnmappedLine[];
};

const agentItemFiltersAnswerShape = {
  ok: z.literal(true),
  game: z.literal('poe2').exactOptional(),
  stats: z.array(agentItemStatRaw),
  unmapped: z.array(
    z.strictObject({
      line: z.string(),
      kind: kindRaw,
      reason: z.enum(AGENT_UNMAPPED_REASONS).exactOptional(),
    }),
  ),
} as const;

const agentItemFiltersAnswerRaw = z.strictObject(agentItemFiltersAnswerShape);
export const AgentItemFiltersAnswerSchema: z.ZodType<AgentItemFiltersAnswer> =
  agentItemFiltersAnswerRaw satisfies SameType<
    AgentItemFiltersAnswer,
    typeof agentItemFiltersAnswerRaw
  >;

export type AgentItemFiltersAnswerPartial = PartialView<AgentItemFiltersAnswer>;

const agentItemFiltersAnswerPartialRaw = z.strictObject(agentItemFiltersAnswerShape).partial();
export const AgentItemFiltersAnswerPartialSchema: z.ZodType<AgentItemFiltersAnswerPartial> =
  agentItemFiltersAnswerPartialRaw satisfies SameType<
    AgentItemFiltersAnswerPartial,
    typeof agentItemFiltersAnswerPartialRaw
  >;
