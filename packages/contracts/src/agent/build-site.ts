// GET /v1/agent/build-site (S43 R15, R20): the strict query with one link, the build behind it, and why a link gave none.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { GameSchema, type Game } from '../common/ids.ts';

/** Longer than any link of a build site: an id has 100 characters at most (R17). */
const MAX_LINK = 500;

/** The link as it was given: the door reads it, and a text that is no link of its sites is `link-unknown`. */
export type AgentBuildSiteQuery = { readonly link: string };

const agentBuildSiteQueryRaw = z.strictObject({ link: z.string().min(1).max(MAX_LINK) });
export const AgentBuildSiteQuerySchema: z.ZodType<AgentBuildSiteQuery> =
  agentBuildSiteQueryRaw satisfies SameType<AgentBuildSiteQuery, typeof agentBuildSiteQueryRaw>;

/** The sites a link is read from (R16). */
export const AGENT_BUILD_SITES = [
  'maxroll',
  'pobcodes',
  'pobbin',
  'poeninja',
  'pastebin',
  'rentry',
  'poedb',
  'poe2db',
] as const;

export type AgentBuildSiteAnswer = {
  readonly ok: true;
  readonly site: (typeof AGENT_BUILD_SITES)[number];
  /** The game of the build itself, by its root element. */
  readonly game: Game;
  readonly id: string;
  /** The export code or the XML, as the site sent it. */
  readonly code: string;
  readonly fetchedAt: string;
  /** R19: the game the link named, only when the build is of the other one. */
  readonly linkGame?: Game;
  /** The game whose address gave it, only for a link with an address per game. */
  readonly askedAs?: Game;
};

const agentBuildSiteAnswerRaw = z.strictObject({
  ok: z.literal(true),
  site: z.enum(AGENT_BUILD_SITES),
  game: GameSchema,
  id: z.string().min(1),
  code: z.string().min(1),
  fetchedAt: z.iso.datetime(),
  linkGame: GameSchema.exactOptional(),
  askedAs: GameSchema.exactOptional(),
});
export const AgentBuildSiteAnswerSchema: z.ZodType<AgentBuildSiteAnswer> =
  agentBuildSiteAnswerRaw satisfies SameType<AgentBuildSiteAnswer, typeof agentBuildSiteAnswerRaw>;

/** R20, and `off` for a call that ended before the site answered. Each is a code of `PobRefusalCode` too. */
const CODES = [
  'link-unknown',
  'needs-browser',
  'not-found',
  'site-wait',
  'site-down',
  'not-a-build',
  'off',
] as const;

export type AgentBuildSiteRefusal = {
  readonly ok: false;
  readonly code: (typeof CODES)[number];
  /** For the reader as it is. That of `link-unknown` lists the sites. */
  readonly message: string;
  /** Always there with `site-wait`. */
  readonly retryAfterS?: number;
};

const agentBuildSiteRefusalRaw = z
  .strictObject({
    ok: z.literal(false),
    code: z.enum(CODES),
    message: z.string().min(1),
    retryAfterS: z.int().min(1).exactOptional(),
  })
  .refine(({ code, retryAfterS }) => code !== 'site-wait' || retryAfterS !== undefined, {
    path: ['retryAfterS'],
    error: 'a site-wait refusal carries retryAfterS',
  });
export const AgentBuildSiteRefusalSchema: z.ZodType<AgentBuildSiteRefusal> =
  agentBuildSiteRefusalRaw satisfies SameType<
    AgentBuildSiteRefusal,
    typeof agentBuildSiteRefusalRaw
  >;
