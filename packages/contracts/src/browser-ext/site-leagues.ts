// The league names of the trade site's list (`GET data/leagues`) as an unpaired extension keeps them, each entry judged alone. Exports siteLeagueNames.
import { z } from 'zod';
import { LeagueIdSchema } from '../common/ids.ts';

const listRaw = z.looseObject({ result: z.array(z.unknown()) });
const entryRaw = z.looseObject({ id: LeagueIdSchema, realm: z.string() });

/** The names of `realm` in the site's order: an entry no league name fits is left out, an answer that is no list has none. */
export const siteLeagueNames = (answer: unknown, realm: string): readonly string[] =>
  (listRaw.safeParse(answer).data?.result ?? []).flatMap((entry) => {
    const league = entryRaw.safeParse(entry).data;
    return league?.realm === realm ? [league.id] : [];
  });
