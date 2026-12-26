// The one league chooser: "the" league of a trade-site list is the first challenge league GGG lists.
// APT's rule (patches/apt/0011-english-first-league.patch): permanent and private leagues are skipped, GGG's order kept.

// PoE2 1.0 (11.12.2026): Early Access characters move to a separate permanent league whose exact name GGG had not
// published, so any id holding `Standard`, `Hardcore` or `Early Access` as words is a permanent league or its form.
const PERMANENT = /\b(?:Standard|Hardcore|Early Access)\b/u;
const PRIVATE = /\(PL\d+\)$/u;

/** A permanent league or one of its forms; the league epoch compares only these ids. */
export const isPermanentLeague = (id: string): boolean => PERMANENT.test(id);

/** APT's `isPrivateLeague`: a private league, or a Ruthless one. */
const isPrivate = (id: string): boolean => id.includes('Ruthless') || PRIVATE.test(id);

// GGG's Hardcore and SSF forms (PoE1 28.08.2026: Hardcore SSF, HC SSF Allflame, Solo Self-Found; PoE2 alike).
const HARDCORE = /^(?:HC|Hardcore)\b/u;
const SSF = /\bSSF\b|^Solo Self-Found$/u;

/** An SSF league: the trade site holds no listings there, so it is never priced in. */
export const isSsfLeague = (id: string): boolean => SSF.test(id);

/**
 * `configured` is `league` or one of its variants (`HC <league>`, `SSF <league>`, `Hardcore <league>`): GGG
 * names a challenge league's variants with its name last.
 */
export const isLeagueOrVariant = (configured: string, league: string): boolean =>
  configured === league || configured.endsWith(` ${league}`);

/**
 * The first league in GGG's order that is neither permanent, private, Ruthless, Hardcore nor SSF, null when the list
 * holds none: whatever order the site lists the new league and its forms in, the base wins. An event league GGG lists
 * first is picked; the notice names it.
 */
export const challengeLeagueOf = (ids: readonly string[]): string | null =>
  ids.find(
    (id) => !isPermanentLeague(id) && !isPrivate(id) && !HARDCORE.test(id) && !isSsfLeague(id),
  ) ?? null;
