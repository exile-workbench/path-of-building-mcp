// accountOf (S16 R24): the session's account as GGG's /my-account page shows it, read from the first view-profile link. Pure.
import type { Result } from '../result.ts';

// The first profile link of the page, its slug up to the closing quote or a path, query or fragment mark.
const PROFILE_LINK = /view-profile\/([^"'?#/<>\s]+)/u;
// The pricer's rule (service-surface.md:828-832): a name of 1 to 32 characters, a dash, four digits.
const SLUG = /^[^\s#/]{1,32}-\d{4}$/u;

const malformed = (error: unknown): Result<never, string> => ({
  ok: false,
  error: error instanceof Error ? error.message : String(error),
});

/** The slug unescaped, or the URIError's message for a malformed escape. */
const decoded = (slug: string): Result<string, string> => {
  try {
    return { ok: true, value: decodeURIComponent(slug) };
  } catch (error) {
    return malformed(error);
  }
};

/** `Name#1234` from the page's first `view-profile/Name-1234` link, null when that link is absent or fails the form. */
export const accountOf = (html: string): string | null => {
  const slug = PROFILE_LINK.exec(html)?.[1];
  if (slug === undefined) {
    return null;
  }
  const name = decoded(slug);
  if (!name.ok || !SLUG.test(name.value)) {
    return null;
  }
  const dash = name.value.lastIndexOf('-');
  return `${name.value.slice(0, dash)}#${name.value.slice(dash + 1)}`;
};
