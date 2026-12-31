// @layer unit. The command `search`: what it sends, how it answers what it found over its pages, and a refusal for each thing it cannot do.
import type { AgentSearchAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { refusal } from '../market/market.testkit.ts';
import { page } from '../market/slot.testkit.ts';
import { marketCommands } from './upgrades.testkit.ts';

const QUERY = {
  stats: [
    { type: 'and', filters: [{ id: 'explicit.stat_3299347043', value: { min: 60 } }] },
    { type: 'weight', filters: [{ id: 'explicit.stat_3299347043', value: { weight: 2 } }] },
  ],
} as const;

const ALLIES_TOO = 'explicit.stat_3408222535';

type Bench = ReturnType<typeof marketCommands>;

const opened = async (more: Parameters<typeof marketCommands>[0] = {}) => {
  const t = marketCommands(more);
  const args = { build_id: await t.load(), slot: 'Ring 1', query: QUERY };
  const said = async (over: object = {}): Promise<string> => t.text('search', { ...args, ...over });
  return { t, said };
};

const handlesIn = (text: string): readonly string[] =>
  [...text.matchAll(/^ {3}asks .*(L[0-9a-f]{10})$/gmu)].map(([, handle = '']) => handle);

const pagesOf = async (t: Bench, first: string): Promise<readonly string[]> => {
  const runId = /`run_id` (\S+)/u.exec(first)?.[1] ?? 'none';
  const count = Number(/^Page 1 of (\d+)/mu.exec(first)?.[1] ?? 1);
  const others = Array.from({ length: count - 1 }, async (_, i) =>
    t.text('run', { run_id: runId, page: i + 2 }),
  );
  return [first, ...(await Promise.all(others))];
};

const gone = (answer: AgentSearchAnswer): AgentSearchAnswer => {
  const [first, second, ...listings] = answer.listings;
  return second === undefined || first === undefined
    ? answer
    : { ...answer, listings: [{ ...second, price: null }, ...listings] };
};

describe('search', () => {
  it('sends the query sorted by its weights, page by page, and never takes it from the archive', async () => {
    const { t, said } = await opened();
    await said();

    const asked = t.market.market.search.asked();
    expect(asked.map(({ offset }) => offset)).toEqual([0, 10, 20]);
    expect(asked[0]).toMatchObject({
      ...{ purpose: 'pob search Ring 1', maxAgeMinutes: 0 },
      query: {
        query: { status: { option: 'securable' }, stats: [QUERY.stats[1], QUERY.stats[0]] },
        sort: { 'statgroup.0': 'desc' },
      },
    });
  });

  it('asks the site anew for page 1, as without a page, and never for a later one', async () => {
    const { t, said } = await opened();
    await said();
    const once = t.market.market.search.asked().length;
    await said({ page: 1 });
    expect(t.market.market.search.asked()).toHaveLength(2 * once);
    await said({ page: 2 });
    expect(t.market.market.search.asked()).toHaveLength(2 * once);
  });

  it('names the best listing first, with its handle, and the link of the query', async () => {
    const { t, said } = await opened();
    const text = await said();

    expect(text.split('\n')[0]).toMatch(
      /^Ring 1: the best measured listing is .*, \+50% by the score as it reads, asks .*, handle L[0-9a-f]{10}/u,
    );
    expect(text).toContain(
      'found 30, read 30 in the order of the search, measured 30, without numbers 0',
    );
    expect(text).toMatch(
      /^Link of this search: https:\/\/trade\.example\/trade2\/search\/poe2\//mu,
    );
    const handle = /handle (L[0-9a-f]{10})/u.exec(text)?.[1];
    expect(await t.text('listing', { item_id: handle })).toContain('Asked by its seller');
  });

  it('shows every measured listing once over its pages, and searches no more for them', async () => {
    const { t, said } = await opened();
    t.market.market.search.standing(({ offset = 0 }) => page('ring', { offset, total: 60 }));
    const pages = await pagesOf(t, await said());
    const handles = pages.flatMap(handlesIn);

    expect(pages.length).toBeGreaterThan(1);
    expect(handles).toHaveLength(50);
    expect(new Set(handles).size).toBe(50);
    expect(pages[0]).toContain('\n\nWhat these numbers stand on:\n');
    expect(t.market.market.calls().search).toBe(5);
  });

  it('says how many listings were not read, and why', async () => {
    const { t, said } = await opened();
    t.market.market.search.standing(() => gone(page('ring', { total: 10 })));

    expect(await said()).toContain(
      'measured 8, without numbers 0. Not among them: 1 gone between the search and the reading, 1 with no price',
    );
  });

  it('puts what falls under a floor of `hold` apart, with the figure', async () => {
    const { said } = await opened();
    const text = await said({ hold: [{ stat: 'CombinedDPS', least: 1200 }] });

    expect(text).toMatch(/^Ring 1: the best measured listing is /mu);
    expect(text).toContain('Apart, under a floor of `hold`:');
    expect(text).toContain(
      'Under a floor of `hold`: CombinedDPS is 1,000, it has to be at least 1,200',
    );
  });

  it('answers what is ready with the id of its run when the call does not wait', async () => {
    const { t, said } = await opened();
    const early = await said({ wait_s: 0 });
    const runId = /`run_id` (\S+)/u.exec(early)?.[1];

    expect(early).toMatch(/^NOT FINISHED\. /u);
    expect(await t.text('run', { run_id: runId })).toContain('the best measured listing is');
    expect(t.market.market.calls().search).toBe(3);
  });

  it('cancelled before the site answered says that nothing was searched', async () => {
    const { t, said } = await opened();
    t.market.market.search.hold();
    const runId = /`run_id` (\S+)/u.exec(await said({ wait_s: 0 }))?.[1];

    expect(await t.text('run', { run_id: runId, cancel: true })).toContain(
      'Ring 1: nothing was searched, so nothing is said of better items. Left out: the search as asked: the run ended, cancelled',
    );
  });

  it('says that the site has nothing for the query', async () => {
    const { t, said } = await opened();
    t.market.market.search.standing(() => page('none', { total: 0 }));

    expect((await said({ query: { type: 'Gold Ring' } })).split('\n')[0]).toBe(
      'Ring 1: the trade site has no listing for this query',
    );
  });

  it('says what it asked for in words when the site has nothing for its lines', async () => {
    const { t, said } = await opened();
    t.market.market.search.standing(() => page('none', { total: 0 }));

    expect((await said()).split('\n')[0]).toBe(
      'Ring 1: the trade site has no listing for this query. It asks for weighted sum of: "# to maximum Life" (explicit, weight 2); all of: "# to maximum Life" (explicit, min 60)',
    );
  });

  it('takes the words of a line in place of its id, sends the id and says the words', async () => {
    const { t, said } = await opened();
    const line = 'You and Allies in your Presence have 16% increased Attack Speed';
    const text = await said({
      query: { stats: [{ type: 'and', filters: [{ line, value: { min: 16 } }] }] },
    });

    expect(t.market.market.search.asked()[0]).toMatchObject({
      query: {
        query: {
          stats: [{ type: 'and', filters: [{ id: ALLIES_TOO, value: { min: 16 } }] }],
        },
      },
    });
    expect(text).toContain(
      'It asks for all of: "You and Allies in your Presence have #% increased Attack Speed" (explicit, min 16)',
    );
  });

  it('stops after the first page when none of it can stand in the slot, and says why', async () => {
    const { t, said } = await opened({
      before: async (request) =>
        Promise.resolve(
          request.op === 'read-listing'
            ? { ok: true, value: { refused: { code: 'does-not-fit', message: 'no ring' } } }
            : null,
        ),
    });
    t.market.market.search.standing(({ offset = 0 }) => page('ring', { offset, total: 50 }));
    const text = await said();

    expect(text.split('\n')[0]).toBe(
      'Ring 1: none of the 10 listings that were read could be measured. The first: no ring',
    );
    expect(text).toMatch(
      /^Left out: the search as asked from page 2 on: .*no ring, and so for each/mu,
    );
    expect(t.market.market.calls().search).toBeLessThanOrEqual(2);
  });
});

describe('a refusal of search', () => {
  it.each([
    [
      'of neither form',
      { query: undefined },
      /^bad-arguments: .*exactly one of `query` and `link`/u,
    ],
    ['of both forms', { link: 'https://trade.example/x' }, /^bad-arguments: .*exactly one of/u],
    [
      'of a link with an id alone',
      { query: undefined, link: 'https://trade.example/trade2/search/poe2/Rites/9jGoLzqVSK' },
      /^link-unknown: .*only the id of a search.*Nothing was searched\.\nhint: .*`query`/u,
    ],
    [
      'of a query that asks for nothing',
      { query: {} },
      /^bad-arguments: The query asks for nothing/u,
    ],
    [
      'of a slot nobody has',
      { slot: 'Third Hand' },
      /^slot-not-searchable: Third Hand was not searched: .*\nhint: `slot`: /u,
    ],
    [
      'of a floor for no number',
      { hold: [{ stat: 'Lief', least: 1 }] },
      /^bad-arguments: "Lief" in `hold` is no number of this build\. Nothing was searched\.\nhint: .*Life/u,
    ],
    [
      'of words that fit no line',
      {
        query: {
          stats: [
            {
              type: 'and',
              filters: [{ line: 'Allies in your Presence have increased Attack Speed' }],
            },
          ],
        },
      },
      /^line-not-mapped: .*Nothing was searched\.\nhint: .*"Allies in your Presence have #% increased Attack Speed" .*"You and Allies in your Presence have #% increased Attack Speed" /u,
    ],
    [
      'of a group with no filter',
      { query: { stats: [...QUERY.stats, { type: 'count', value: { min: 1 }, filters: [] }] } },
      /^bad-arguments: Group 3 of `stats`, of the type count, holds no filter\. Nothing was searched\./u,
    ],
  ])('%s asks the site for nothing', async (_, over, words) => {
    const { t, said } = await opened();

    expect(await said(over)).toMatch(words);
    expect(t.market.market.calls().search).toBe(0);
  });

  it("gives the site's own words, and the ids its list does not have", async () => {
    const { t, said } = await opened();
    const text = 'GGG refused: Unknown stat provided';
    t.market.market.search.standing(() => ({ ...refusal('ggg'), text }));
    const query = { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_0' }] }] };

    expect(await said({ query })).toBe(
      `market-refused: Nothing was searched: ${text}.\nhint: Path of Building's list of the site's lines does not have: explicit.stat_0`,
    );
  });

  it('names the wait of the bank', async () => {
    const { t, said } = await opened();
    t.market.market.search.standing(() => refusal('bank', { retryAfterS: 120 }));

    expect(await said()).toBe(
      'market-refused: Nothing was searched: the bank says wait 120 seconds.\nhint: ask again in 120 s',
    );
  });
});
