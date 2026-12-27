// @layer unit. The answer of `search`: the parts its listings stand in, the link it was given, and the lines every listing has.
import { describe, expect, it } from 'vitest';
import { queryOfJson, type OwnQuery } from './own-query.ts';
import { createOwnSearch } from './own-search.ts';
import { ownSearchData, ownSearchHead, ownSearchRows } from './own-search-text.ts';
import { idsOf, page, type Worth } from './slot.testkit.ts';
import { upgradeWorld, worn } from './upgrades.testkit.ts';

const PARTS = { site: 'https://trade.example', nowMs: 1_792_308_600_000 } as const;

const UNREAD = 'Your Rings hum';

/** Five listings: a gain, a gain that breaks, a loss, one that cannot be worn and one with a line that is not read. */
const worths = (): Readonly<Record<string, Worth>> => ({
  ringx0: { gain: 0.2 },
  ringx1: {
    gain: 0.4,
    parts: {
      losses: [
        {
          ...{ breaks: true, kind: 'skill', what: 'a skill is gone', from: null, to: null },
        },
      ],
    },
  },
  ringx2: { gain: -0.1 },
  ringx3: {
    gain: 0.5,
    parts: { wearable: { ok: false, missing: [{ what: 'level', need: 99, have: 88 }] } },
  },
  ringx4: { gain: 0.3, parts: { notRead: [UNREAD] } },
});

const near = (value: number): unknown => expect.closeTo(value, 6);

const answered = async (more: Partial<OwnQuery> = {}, total = 5) => {
  const world = upgradeWorld([worn('Ring 1')], (text) => ({
    gain: 0,
    ...Object.entries(worths()).find(([id]) => text.includes(id))?.[1],
  }));
  world.market.search.standing(({ offset = 0 }) =>
    page('ring', { total, offset, ids: offset === 0 ? idsOf('ring', 0, 5) : [] }),
  );
  const own = queryOfJson({ type: 'Gold Ring' });
  if (!own.ok) {
    throw new Error(own.error.message);
  }
  const done = await createOwnSearch(world.parts)(
    { build: world.ask.build, slot: 'Ring 1', own: { ...own.value, ...more }, hold: [] },
    { ...world.upgradeRun, report: () => undefined },
  );
  if (!done.ok) {
    throw new Error(done.error.message);
  }
  return done.value;
};

describe('the answer of a search', () => {
  it('has every listing once, in its part, and the best that breaks nothing in its first line', async () => {
    const answer = await answered();
    const text = ownSearchRows(answer, PARTS).join('\n');
    const titles = [...text.matchAll(/^(?:Better|Not better|Apart).*:$/gmu)].map(
      ([title]) => title,
    );

    expect(ownSearchHead(answer, PARTS, 'NOT FINISHED')).toEqual([
      expect.stringMatching(/^Ring 1: the best measured listing is .*\+20%.*breaks nothing/u),
    ]);
    expect(titles).toEqual([
      'Better as they read, and they break nothing that Path of Building checks:',
      'Better by the score, and they break something:',
      'Not better as they read:',
      'Apart, cannot be worn today:',
      'Apart, Path of Building has no model for what they do, so they have no rank:',
    ]);
    expect(text.match(/; handle L/gu)).toHaveLength(5);
    expect(text).toContain('BREAKS a skill is gone');
    expect(text).toContain('Cannot be worn now: level 99 needed, 88 there');
    expect(text).toContain(`PoB counts this without: ${UNREAD}`);
  });

  it.each([
    ['weights', 1999, false],
    ['weights', 2000, true],
    // Without weights the site counts further.
    ['no weights', 2000, false],
  ])('by %s with %i found says whether the site counted them all', async (what, total, capped) => {
    const stats = what === 'weights' ? [{ type: 'weight', filters: [] }] : [];
    const body = { query: { type: 'Gold Ring', stats }, sort: {} };
    const text = ownSearchHead(await answered({ body }, total), PARTS, '').join('\n');

    expect(text.includes('The site counts no further than')).toBe(capped);
  });

  it('says that a link names another league than the one that was searched', async () => {
    const text = ownSearchRows(await answered({ league: 'Standard' }), PARTS).join('\n');

    expect(text).toContain(
      'The link you gave names the league Standard, it was searched in Forbidden Rites',
    );
  });

  it('holds the query that was sent and the rows as data', async () => {
    const answer = await answered();

    expect(ownSearchData(answer, PARTS)).toMatchObject({
      ...{ slot: 'Ring 1', query: answer.own.body, league: 'Forbidden Rites' },
      counted_to_the_end: true,
      counts: { found: 5, fetched: 5, measured: 5, refused: 0 },
      rows: [
        { row: { score: near(0.2) } },
        { row: { score: near(0.4) } },
        { row: { score: near(-0.1) } },
      ],
      apart: {
        under_a_floor: [],
        cannot_be_worn: [{ row: { score: near(0.5) } }],
        not_modelled: [{ row: { score: null } }],
      },
    });
  });
});
