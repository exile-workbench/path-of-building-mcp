// A trade query of the caller's own: read from its JSON or out of a link of the trade site, and made into the one form the search door takes, with every change of it named.
import { gunzipSync } from 'node:zlib';
import { parseJsonText, type Game, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { SiteLines } from './deps.ts';
import { askedOf, GroupSchema, groupsReady, type AskedGroup, type Group } from './own-groups.ts';
import { refused } from './own-lines.ts';
import type { SiteStats } from './plan/query.ts';
import type { SearchAsk } from './port.ts';

type SearchBody = SearchAsk['query'];

export type OwnQuery = {
  /** As it is sent. */
  readonly body: SearchBody;
  /** What was put in or changed, in words. */
  readonly changed: readonly string[];
  /** What its lines ask for, in words. */
  readonly asked: readonly AskedGroup[];
  /** The league the link names. Null for a query. */
  readonly league: string | null;
};

/** Where a link has to lead. */
type Place = { readonly site: string; readonly game: Game; readonly lines: SiteLines };

/** The door takes 65,536 bytes with what goes beside the query. */
const MAX_BYTES = 60_000;

const SECURABLE = 'securable';

const InnerSchema = z.looseObject({
  status: z
    .union([z.string(), z.looseObject({ option: z.string() }).transform(({ option }) => option)])
    .optional(),
  stats: z.array(GroupSchema).optional(),
});
type Inner = z.infer<typeof InnerSchema>;

const SortSchema = z.record(z.string(), z.enum(['asc', 'desc']));
const BodySchema = z.looseObject({ query: InnerSchema, sort: SortSchema.optional() });
const MembersSchema = z.record(z.string(), z.unknown());

/** One of them at least makes a question of it. */
const ASKS: readonly string[] = ['name', 'type', 'term', 'stats', 'filters'] as const;

const FORM =
  'the body the trade site\'s own search takes, for example {"query": {"stats": [{"type": "weight", "filters": [{"id": "explicit.stat_3299347043", "value": {"weight": 1}}]}], "filters": {"type_filters": {"filters": {"category": {"option": "armour.gloves"}}}}}, "sort": {"statgroup.0": "desc"}}';

const issueText = ({ issues }: z.ZodError): string =>
  issues.map(({ path, message }) => `${path.map(String).join('.')}: ${message}`).join('; ');

const isWeight = ({ type, disabled }: Group): boolean =>
  (type === 'weight' || type === 'weight2') && disabled !== true;

/** Whether the query has a group of weights that counts. */
export const isWeighted = ({ body }: Pick<OwnQuery, 'body'>): boolean =>
  z.array(GroupSchema).safeParse(body.query['stats']).data?.some(isWeight) ?? false;

/** The site sorts by a group of its place: `statgroup.0` is the first, and that is where the weights go. */
const weightsFirst = (stats: readonly Group[]): readonly Group[] | null => {
  const weights = stats.find(isWeight);
  return weights === undefined ? null : [weights, ...stats.filter((group) => group !== weights)];
};

const statusChange = (status: Inner['status']): readonly string[] =>
  status === undefined || status === SECURABLE
    ? []
    : [
        `its status "${status}" became "${SECURABLE}", instant buyout, the only listings that are searched here`,
      ];

type Source = { readonly league: string | null; readonly lines: SiteLines };

const readyOf = (
  { query, sort, ...rest }: z.infer<typeof BodySchema>,
  { league, lines }: Source,
): OwnQuery => {
  const { status, ...asked } = query;
  const weighted = sort === undefined ? weightsFirst(query.stats ?? []) : null;
  const stats = weighted ?? query.stats;
  const added =
    weighted === null
      ? ({ price: 'asc' } as const)
      : ({ 'statgroup.0': 'desc' } satisfies z.infer<typeof SortSchema>);
  const sorted =
    weighted === null
      ? 'it names no `sort`, so the cheapest come first'
      : 'it names no `sort`, so it is sorted by its weighted sum, the biggest first';
  return {
    body: {
      ...rest,
      query: {
        ...asked,
        status: { option: SECURABLE },
        ...(stats === undefined ? {} : { stats }),
      },
      sort: sort ?? added,
    },
    changed: [...statusChange(status), ...(sort === undefined ? [sorted] : [])],
    asked: askedOf(stats ?? [], lines),
    league,
  };
};

/** The site's body, or its `query` alone with a `sort` beside its members. */
const bodyOf = (raw: Readonly<Record<string, unknown>>): unknown => {
  if ('query' in raw) {
    return raw;
  }
  const { sort, ...query } = raw;
  return sort === undefined ? { query } : { query, sort };
};

const readBody = (
  raw: Readonly<Record<string, unknown>>,
  source: Source,
): Result<OwnQuery, Refusal> => {
  const read = BodySchema.safeParse(bodyOf(raw));
  if (!read.success) {
    return refused(
      'bad-arguments',
      `The query is not one the trade site takes: ${issueText(read.error)}`,
      FORM,
    );
  }
  if (!ASKS.some((member) => member in read.data.query)) {
    return refused(
      'bad-arguments',
      `The query asks for nothing: it has none of ${ASKS.join(', ')}`,
      FORM,
    );
  }
  const { query } = read.data;
  const stats = groupsReady(query.stats ?? [], {
    lines: source.lines,
    from: source.league === null ? 'query' : 'link',
  });
  if (!stats.ok) {
    return stats;
  }
  const own = readyOf(
    query.stats === undefined
      ? read.data
      : { ...read.data, query: { ...query, stats: [...stats.value] } },
    source,
  );
  const bytes = Buffer.byteLength(JSON.stringify(own.body));
  return bytes > MAX_BYTES
    ? refused(
        'bad-arguments',
        `The query has ${String(bytes)} bytes, at most ${String(MAX_BYTES)} are taken`,
        'ask with fewer filters',
      )
    : { ok: true, value: own };
};

const LINKS =
  'a link of the trade site of Path of Exile 2 holds its query. From one that does not, give the query itself in `query`';

const linkRefused = (message: string): ReturnType<typeof refused> =>
  refused('link-unknown', message, LINKS);

const GAMES = {
  trade: { game: 'poe1', name: 'Path of Exile 1' },
  trade2: { game: 'poe2', name: 'Path of Exile 2' },
} as const satisfies Readonly<Record<string, { readonly game: Game; readonly name: string }>>;

type LinkParts = {
  readonly league: string;
  /** The JSON of a query, or what stands in the place of a search's id. */
  readonly holds: { readonly json: string } | { readonly id: string };
};

const partsOf = (link: string, { site, game }: Place): Result<LinkParts, Refusal> => {
  const url = URL.parse(link);
  const { hostname } = new URL(site);
  if (url === null || url.hostname.replace(/^www\./u, '') !== hostname.replace(/^www\./u, '')) {
    return linkRefused('This is no link of the trade site');
  }
  // The realm stands in the path of PoE2 alone.
  const parts =
    /^\/(?<kind>trade2?)\/search(?:\/poe2)?\/(?<league>[^/]+)(?:\/(?<id>[^/]+))?\/?$/u.exec(
      url.pathname,
    )?.groups;
  const kind = parts?.['kind'] === 'trade' ? 'trade' : 'trade2';
  const league = parts?.['league'];
  if (league === undefined) {
    return linkRefused('This link of the trade site leads to no search');
  }
  if (GAMES[kind].game !== game) {
    return linkRefused(
      `The link is a search of ${GAMES[kind].name}, the build is of the other game`,
    );
  }
  const json = url.searchParams.get('q');
  const id = parts?.['id'];
  if (json === null && id === undefined) {
    return linkRefused('The link names a league and no search');
  }
  const holds = json === null ? { id: id ?? '' } : { json };
  return {
    ok: true,
    value: { league: new URLSearchParams(`league=${league}`).get('league') ?? league, holds },
  };
};

/** The query a link of PoE2 holds in the place of an id: gzip, then base64url. */
const unpacked = (id: string): Result<string, Refusal> => {
  const bytes = Buffer.from(id.replaceAll('%3D', ''), 'base64url');
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return linkRefused(
      `The link holds only the id of a search, "${id}", and nothing here reads a search back by its id`,
    );
  }
  try {
    const text = gunzipSync(bytes, { maxOutputLength: MAX_BYTES }).toString('utf8');
    return { ok: true, value: text };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return linkRefused(
      `The query in the link cannot be unpacked, the link is cut or changed: ${why}`,
    );
  }
};

export const queryOfLink = (link: string, place: Place): Result<OwnQuery, Refusal> => {
  const parts = partsOf(link.trim(), place);
  if (!parts.ok) {
    return parts;
  }
  const { league, holds } = parts.value;
  const text = 'json' in holds ? { ok: true as const, value: holds.json } : unpacked(holds.id);
  if (!text.ok) {
    return text;
  }
  const json = parseJsonText(text.value);
  const members = MembersSchema.safeParse(json.ok ? json.value : null);
  return members.success
    ? readBody(members.data, { league, lines: place.lines })
    : linkRefused('What the link holds is no query');
};

export const queryOfJson = (
  query: Readonly<Record<string, unknown>>,
  lines: SiteLines,
): Result<OwnQuery, Refusal> => readBody(query, { league: null, lines });

const FiltersSchema = z.object({ filters: z.array(z.object({ id: z.string() })) });

/** The ids of its lines that Path of Building's list of the site's lines does not have: the site names none when it refuses. */
export const idsNotListed = ({ body }: OwnQuery, listed: SiteStats): readonly string[] => {
  const stats = z.array(z.unknown()).safeParse(body.query['stats']);
  const ids = (stats.success ? stats.data : []).flatMap((group) => {
    const read = FiltersSchema.safeParse(group);
    return read.success ? read.data.filters.map(({ id }) => id) : [];
  });
  return [...new Set(ids)].filter((id) => !listed.has(id));
};
