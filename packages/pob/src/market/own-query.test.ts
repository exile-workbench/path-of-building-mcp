// @layer unit. A trade query of the caller's own: the forms it is read from, what is changed in it, and the refusal of each thing that holds none.
import { gzipSync } from 'node:zlib';
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { SiteLines } from './deps.ts';
import { idsNotListed, queryOfJson, queryOfLink } from './own-query.ts';

const SITE = 'https://www.trade.example';
const LEAGUE = `${SITE}/trade2/search/poe2/Forbidden%20Rites`;

const WEIGHTS = {
  type: 'weight',
  value: { min: 10 },
  filters: [{ id: 'explicit.stat_1', value: { weight: 2 } }],
} as const;
const FLOORS = {
  type: 'and',
  filters: [{ id: 'explicit.stat_2', value: { min: 60 } }],
} as const;
const GLOVES = { type_filters: { filters: { category: { option: 'armour.gloves' } } } } as const;
const SECURABLE = { option: 'securable' } as const;
const BY_SUM = 'it names no `sort`, so it is sorted by its weighted sum, the biggest first';

const packed = (query: unknown): string =>
  gzipSync(typeof query === 'string' ? query : JSON.stringify(query)).toString('base64url');

const LINES = [
  ['explicit.stat_1', ['# to Spirit']],
  ['explicit.stat_2', ['# to maximum Life']],
] as const;
const ASKED_WEIGHTS = {
  how: 'weighted sum of (min 10)',
  lines: ['"# to Spirit" (explicit, weight 2)'],
} as const;
const ASKED_FLOORS = { how: 'all of', lines: ['"# to maximum Life" (explicit, min 60)'] } as const;

const listed = (): SiteLines => new Map<string, readonly string[]>(LINES);

const ofJson = (query: Readonly<Record<string, unknown>>) => queryOfJson(query, listed());
const ofLink = (link: string, game: Game = 'poe2') =>
  queryOfLink(link, { site: SITE, game, lines: listed() });

const refusalOf = (read: ReturnType<typeof ofLink>): string =>
  read.ok ? 'read' : `${read.error.code}: ${read.error.message}`;

describe('a query as JSON', () => {
  it('with weights and no sort is sorted by them, and they stand first', () => {
    const read = ofJson({ query: { stats: [FLOORS, WEIGHTS], filters: GLOVES } });

    expect(read).toEqual({
      ok: true,
      value: {
        body: {
          query: { status: SECURABLE, stats: [WEIGHTS, FLOORS], filters: GLOVES },
          sort: { 'statgroup.0': 'desc' },
        },
        changed: [BY_SUM],
        asked: [ASKED_WEIGHTS, ASKED_FLOORS],
        league: null,
      },
    });
  });

  it.each([
    ['a sort of its own', { query: { stats: [FLOORS, WEIGHTS] }, sort: { 'statgroup.1': 'desc' } }],
    ['the sort beside its members', { stats: [FLOORS, WEIGHTS], sort: { 'statgroup.1': 'desc' } }],
  ])('with %s is sent as it is', (_, query) => {
    expect(ofJson(query)).toEqual({
      ok: true,
      value: {
        body: {
          query: { status: SECURABLE, stats: [FLOORS, WEIGHTS] },
          sort: { 'statgroup.1': 'desc' },
        },
        changed: [],
        asked: [ASKED_FLOORS, ASKED_WEIGHTS],
        league: null,
      },
    });
  });

  it('with no weights that count shows the cheapest first', () => {
    const off = { ...WEIGHTS, disabled: true };
    const read = ofJson({ name: 'Bloom', stats: [off] });

    expect(read).toMatchObject({
      value: {
        body: { query: { name: 'Bloom', stats: [off] }, sort: { price: 'asc' } },
        changed: ['it names no `sort`, so the cheapest come first'],
      },
    });
  });

  it.each([{ option: 'online' }, 'online'])(
    'with the status %j says that it was changed',
    (status) => {
      const read = ofJson({ query: { status, type: 'Vaal Gloves' }, sort: { price: 'asc' } });

      expect(read).toMatchObject({
        value: {
          body: { query: { status: SECURABLE } },
          changed: [
            'its status "online" became "securable", instant buyout, the only listings that are searched here',
          ],
        },
      });
    },
  );

  it.each([
    [
      'asks for nothing',
      { query: { status: SECURABLE } },
      /asks for nothing: it has none of name/u,
    ],
    [
      'has groups in no list',
      { query: { stats: WEIGHTS } },
      /not one the trade site takes: query\.stats/u,
    ],
    ['sorts by no direction', { type: 'Ring', sort: { price: 'up' } }, /sort\.price/u],
    ['is too long', { name: 'x'.repeat(60_001) }, /at most 60000 are taken/u],
  ])('that %s is refused', (_, query, words) => {
    const read = ofJson(query);

    expect(refusalOf(read)).toMatch(words);
    expect(refusalOf(read)).toMatch(/^bad-arguments: .*Nothing was searched\.$/u);
  });
});

describe('a link', () => {
  const query = { status: SECURABLE, stats: [WEIGHTS], filters: GLOVES } as const;

  it.each([
    ['in the place of an id', `${LEAGUE}/${packed(query)}`],
    ['with the padding of the site', `${LEAGUE}/${packed(query)}%3D%3D`],
    ['in `q`', `${LEAGUE}?q=${encodeURIComponent(JSON.stringify({ query }))}`],
  ])('that holds its query %s is read', (_, link) => {
    expect(ofLink(link)).toEqual({
      ok: true,
      value: {
        body: { query, sort: { 'statgroup.0': 'desc' } },
        changed: [BY_SUM],
        asked: [ASKED_WEIGHTS],
        league: 'Forbidden Rites',
      },
    });
  });

  it('of the other game is read for a build of that game alone', () => {
    const link = `${SITE}/trade/search/Allflame/${packed(query)}`;

    expect(ofLink(link, 'poe1')).toMatchObject({ value: { league: 'Allflame' } });
    expect(refusalOf(ofLink(link))).toMatch(
      /^link-unknown: The link is a search of Path of Exile 1/u,
    );
  });

  it.each([
    [
      `${LEAGUE}/9jGoLzqVSK`,
      /holds only the id of a search, "9jGoLzqVSK", and nothing here reads/u,
    ],
    [`${LEAGUE}/${packed(query).slice(0, 60)}`, /cannot be unpacked, the link is cut or changed/u],
    [`${LEAGUE}/${packed('x'.repeat(60_001))}`, /cannot be unpacked/u],
    [`${LEAGUE}/${packed('no json')}`, /What the link holds is no query/u],
    [LEAGUE, /names a league and no search/u],
    [`${SITE}/trade2/exchange/poe2/Rites/abc`, /leads to no search/u],
    ['https://trade.example.evil/trade2/search/poe2/Rites/abc', /no link of the trade site/u],
    ['gloves', /no link of the trade site/u],
  ])('%s is refused', (link, words) => {
    const read = ofLink(link);

    expect(refusalOf(read)).toMatch(words);
    expect(read).toMatchObject({ error: { code: 'link-unknown', hint: /give the query itself/u } });
  });
});

describe('the groups of a query', () => {
  const empty = { stats: [{ type: 'and', filters: [] }] } as const;

  it('may be empty in a link alone', () => {
    expect(refusalOf(ofJson(empty))).toContain('holds no filter');
    expect(ofLink(`${LEAGUE}/${packed(empty)}`)).toMatchObject({
      value: { asked: [], body: { query: empty } },
    });
  });

  it('are sent with the id of a line that was given in words', () => {
    const read = ofJson({ stats: [{ type: 'and', filters: [{ line: '# to spirit' }] }] });

    expect(read).toMatchObject({
      value: {
        body: { query: { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1' }] }] } },
      },
    });
    expect(JSON.stringify(read)).not.toContain('"line"');
  });
});

describe('the ids of a query', () => {
  it('that the list of the site does not have are named once', () => {
    const read = ofJson({ stats: [WEIGHTS, FLOORS, FLOORS] });

    expect(read.ok ? idsNotListed(read.value, new Set(['explicit.stat_1'])) : null).toEqual([
      'explicit.stat_2',
    ]);
  });
});
