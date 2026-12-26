// @layer unit. Must lines a unique has, over the fake market: the one search for such uniques, and what is said when nothing was searched by a line or no item has it.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { ListRow } from '../engine/protocol.ts';
import { refusal } from './market.testkit.ts';
import type { SearchAsk } from './port.ts';
import { CORRUPTED_RULE } from './price/answer.ts';
import { corruptedFrom, list } from './price/price.testkit.ts';
import { upgradesRows } from './rows.ts';
import { page } from './slot.testkit.ts';
import type { UpgradeAsk, Upgrades } from './upgrade-types.ts';
import { createUpgrades } from './upgrades.ts';
import { upgradeWorld, worn, type UpgradeWorld } from './upgrades.testkit.ts';

const SLOT = 'Jewel 32763';
const COMET = '+2 to Level of all Comet Skills';
const LIFE = '+60 to maximum Life';
const IDS: Readonly<Record<string, string>> = {
  [COMET]: 'explicit.stat_448592698|37',
  [LIFE]: 'explicit.stat_3299347043',
} as const;

/** As PoB's list gives it: the lines of every variant, the chosen one is another gem. */
const PRISM = `Rarity: UNIQUE
Prism of Belief
Diamond
Variant: Arc
Variant: Comet
Selected Variant: 1
LevelReq: 0
Implicits: 0
{variant:1}{range:0.5}+(1-3) to Level of all Arc Skills
{variant:2}{range:0.5}+(1-3) to Level of all Comet Skills
Corrupted`;
const BLOOM = `Rarity: UNIQUE
Bloom
Sapphire
Implicits: 0
{range:0.5}+(40-80) to maximum Life`;

const listed = (name: string, text: string): ListRow => ({
  name,
  changes: [{ kind: 'item', slot: SLOT, text, carry: [] }],
  marks: [],
});

const isForUniques = ({ query }: SearchAsk): boolean => JSON.stringify(query).includes('"unique"');
/** The count of all that has the must lines names no rarity. */
const isForAny = ({ query }: SearchAsk): boolean => !JSON.stringify(query).includes('"rarity"');
const kindOf = (ask: SearchAsk): string => {
  if (isForAny(ask)) {
    return 'any';
  }
  return isForUniques(ask) ? 'uniques' : 'rares';
};

/** `dear` = so many more stand above any budget: the site counts them only where the query has none. */
type Site = { readonly rares: number; readonly uniques: number; readonly dear?: number };

/** A worn jewel, PoB's two uniques, and a site with so many jewels. The found uniques gain 30 %, the rares 5 %. */
const jewelWorld = ({ rares, uniques, dear = 0 }: Site): UpgradeWorld => {
  const world = upgradeWorld([worn(SLOT, { type: 'Jewel' })], (text) => {
    if (text.startsWith('unique')) {
      return { gain: 0.3 };
    }
    return { gain: text.startsWith('rare') ? 0.05 : -0.1 };
  });
  const { market } = world;
  list(market, { 'Prism of Belief': 0.0034, Bloom: 1 });
  market.names.standing(() => ({
    ok: true,
    names: [
      ...[{ name: 'Prism of Belief', bases: ['Diamond'], linesVary: true } as const],
      ...[{ name: 'Bloom', bases: ['Sapphire'] }],
    ].map((each) => ({ ...each, refName: each.name, kind: 'unique' })),
  }));
  market.itemFilters.standing(({ mods }) => ({
    ...{ ok: true, unmapped: [] },
    stats: (mods.explicit ?? []).flat().map((line) => ({
      ...{ lines: [line], kind: 'explicit', tag: 'explicit' },
      filters: [{ id: IDS[line] ?? 'explicit.stat_1', value: { min: 2 } }],
    })),
  }));
  market.search.standing((ask) => {
    const { offset = 0 } = ask;
    switch (kindOf(ask)) {
      case 'any':
        return page('any', { total: rares + uniques + dear, offset, ids: [] });
      case 'uniques':
        return page('unique', {
          total: JSON.stringify(ask.query).includes('"option":"jewel"') ? uniques : 0,
          ...{ offset, divine: 0.5 },
        });
      default:
        return page('rare', { total: rares, offset });
    }
  });
  return world;
};

const UNIQUES = [
  listed('Prism of Belief, Diamond', PRISM),
  listed('Bloom, Sapphire', BLOOM),
] as const;

type Pob = {
  readonly uniques?: readonly ListRow[];
  /** The lines PoB lists for a jewel. */
  readonly ids?: readonly string[];
};

const answerOf = async (
  world: UpgradeWorld,
  ask: Partial<UpgradeAsk>,
  { uniques = UNIQUES, ids = [IDS[LIFE] ?? ''] }: Pob = {},
): Promise<Upgrades> => {
  const { parts, upgradeRun } = world;
  const answer = await createUpgrades({
    ...parts,
    weightsOf: async (asked) => {
      const weighed = await parts.weightsOf(asked);
      return weighed.ok ? { ok: true, value: { ...weighed.value, ids } } : weighed;
    },
    siteStats: () => new Set([...Object.values(IDS), 'explicit.stat_1']),
    uniqueList: async () => Promise.resolve({ ok: true, value: uniques }),
  }).slot({ ...world.ask, ...ask, slot: SLOT, type: null }, upgradeRun);
  if (!answer.ok) {
    throw new Error(answer.error.message);
  }
  return answer.value;
};

const kindsOf = (world: UpgradeWorld): readonly string[] => world.market.search.asked().map(kindOf);
const CAP = { cap: DivineSchema.parse(2) } as const;

const rowsOf = (answer: Upgrades): readonly string[] =>
  upgradesRows(answer, { site: 'https://trade.example', nowMs: 0 }, '');

describe('a must line that only a unique has', () => {
  it('is searched among the uniques, and the found ones are ranked with price, handle and link', async () => {
    // Ten and more: no count without the budget follows.
    const world = jewelWorld({ rares: 0, uniques: 12 });

    const answer = await answerOf(world, { must: [COMET], cap: DivineSchema.parse(2) });

    const asked = world.market.search.asked().filter(isForUniques);
    expect(asked.map(({ query }) => query)).toMatchObject([
      {
        query: {
          filters: {
            type_filters: {
              filters: { category: { option: 'jewel' }, rarity: { option: 'unique' } },
            },
            trade_filters: { filters: { price: {} } },
          },
          stats: [
            { type: 'and', filters: [{ id: 'explicit.stat_448592698|37', value: { min: 2 } }] },
          ],
        },
        sort: { price: 'asc' },
      },
    ]);
    // A unique he cannot wear yet is none to offer.
    expect(JSON.stringify(asked[0]?.query)).toMatch(/"lvl":\{"max":\d+\}/u);
    const text = rowsOf(answer).join('\n');
    expect(text).toMatch(
      /^Jewel 32763: the best measured listing is .*\+30% by the score as it reads, asks 0\.5 divine, handle L[0-9a-f]{10}/u,
    );
    expect(text).toContain('from the search for the uniques with the must lines');
    expect(text).toMatch(/Link of the search for the uniques with the must lines: https:/u);
  });
});

// 25.12.2026, live: no Prism with +2 to Comet under 2 divine, 43 without the budget, and the count asked for rares said "without it 0".
describe('a must line that only a unique has, with none under the budget', () => {
  const dearWorld = (): UpgradeWorld => jewelWorld({ rares: 0, uniques: 0, dear: 43 });
  /** The answer's text, once each kind was asked for in its turn. */
  const counted = async (world: UpgradeWorld): Promise<string> => {
    const answer = await answerOf(world, { must: [COMET], ...CAP });
    expect(kindsOf(world)).toEqual(['rares', 'uniques', 'any']);
    return rowsOf(answer).join('\n');
  };

  it('is counted without the budget among the uniques, and the budget is named', async () => {
    const world = dearWorld();

    const text = await counted(world);

    expect(text).toContain('In the way was the budget: with it the site found 0, without it 43');
    expect(text).not.toContain('Not in the way was the budget');
  });

  it('is counted all the same when the search for the uniques failed, and the budget is not judged', async () => {
    const world = dearWorld();
    world.market.search.next(page('rare', { total: 0 }), refusal('other'));

    const text = await counted(world);

    expect(text).not.toMatch(/in the way was the budget/iu);
    expect(text).toContain('Without the budget the site has 43 items with the must lines');
  });
});

describe('a must line in other words than those of the unique', () => {
  it.each([
    ['+2 Charm Slots', '+(1-2) Charm Slot'],
    ['10% increased Cast Speed', '(-15-15)% reduced Cast Speed'],
    ['8% increased Skill Effect Duration', '(-20-20)% reduced Skill Effect Duration'],
    ['+60 TO maximum life', '+(40-80) to maximum Life'],
  ])('%s is one of %s', async (must, own) => {
    const world = jewelWorld({ rares: 10, uniques: 1 });
    const odd = listed('Odd, Sapphire', `Rarity: UNIQUE\nOdd\nSapphire\nImplicits: 0\n${own}`);

    // Rares can have it too, so the unique's own words decide on the search.
    await answerOf(
      world,
      { must: [must] },
      { uniques: [odd], ids: ['enchant.stat_1', IDS[LIFE] ?? ''] },
    );

    expect(kindsOf(world)).toEqual(['rares', 'uniques']);
  });
});

describe('a must line that rares have', () => {
  it('adds one search when a unique can have it too, and ranks both', async () => {
    const world = jewelWorld({ rares: 10, uniques: 1 });

    const answer = await answerOf(world, { must: [LIFE] });

    expect(world.market.search.asked().map(isForUniques)).toEqual([false, true]);
    const ranked = rowsOf(answer).filter((line) => /^\d\. /u.test(line));
    expect(ranked[0]).toContain('+30%');
    expect(ranked[1]).toContain('+5%');
    // He asked by a line already.
    expect(rowsOf(answer).join('\n')).not.toContain('Not measured by their lines');
  });

  // PoB can list the line under another kind, `enchant` where the filter is `explicit`: it is the same line.
  it('adds none when no unique has it, nor when one has only some of the lines', async () => {
    for (const must of [['+9 to Tea'], [LIFE, '+9 to Tea']]) {
      const world = jewelWorld({ rares: 10, uniques: 1 });
      await answerOf(world, { must }, { ids: ['enchant.stat_1', IDS[LIFE] ?? ''] });
      expect(kindsOf(world)).toEqual(['rares']);
    }
  });

  it('is counted once without the budget, rares and uniques together, and the budget is not blamed', async () => {
    const world = jewelWorld({ rares: 3, uniques: 0, dear: 40 });

    const answer = await answerOf(world, { must: [LIFE], ...CAP });

    expect(kindsOf(world)).toEqual(['rares', 'uniques', 'any']);
    const text = rowsOf(answer).join('\n');
    expect(text).toContain(
      'Without the budget the site has 43 items with the must lines, rares and uniques, also those below the worn item by weight. Under it the searches found 3 rares and 0 uniques',
    );
    expect(text).not.toMatch(/in the way was the budget/iu);
  });
});

describe('the uniques PoB finds better as it writes them', () => {
  const better = (site: Site): UpgradeWorld => {
    const world = jewelWorld(site);
    const { measure } = upgradeWorld([worn(SLOT, { type: 'Jewel' })], () => ({ gain: 0.2 })).parts;
    return { ...world, parts: { ...world.parts, measure } };
  };

  it('are not looked up by name when a must line is given, for they need not have it', async () => {
    const world = better({ rares: 0, uniques: 12 });

    const answer = await answerOf(world, { must: [COMET] });

    expect(kindsOf(world)).toEqual(['rares', 'uniques']);
    expect(JSON.stringify(world.market.search.asked())).not.toContain('"name"');
    const rows = rowsOf(answer);
    expect(rows.filter((row) => /^Unique |^Not measured by their lines/u.test(row))).toEqual([]);
  });

  it('are with none, and one whose lines vary is then not named as unmeasured', async () => {
    const world = better({ rares: 0, uniques: 0 });

    const rows = rowsOf(await answerOf(world, {}));

    expect(JSON.stringify(world.market.search.asked())).toContain('"name":"Prism of Belief"');
    expect(rows.join('\n')).not.toContain('Not measured by their lines');
  });
});

describe('a whole build', () => {
  it('never says that no item has the line under a budget, for it counts nothing without it', async () => {
    const world = jewelWorld({ rares: 0, uniques: 0 });
    const { parts, ask, upgradeRun } = world;

    const answer = await createUpgrades({
      ...{ ...parts, siteStats: () => new Set([...Object.values(IDS), 'explicit.stat_1']) },
    }).all({ ...ask, must: ['+9 to Tea'], ...CAP }, upgradeRun);

    expect(answer.ok).toBe(true);
    expect(answer.ok ? rowsOf(answer.value).join('\n') : '').not.toContain('no item for');
    expect(world.market.search.asked().length).toBeLessThanOrEqual(16);
  });

  it('searches the uniques with the must lines too', async () => {
    const world = jewelWorld({ rares: 0, uniques: 2 });
    const { parts, ask, upgradeRun } = world;

    const answer = await createUpgrades({
      ...parts,
      siteStats: () => new Set(Object.values(IDS)),
      uniqueList: async (_, slot) =>
        Promise.resolve({
          ok: true,
          value: slot === SLOT ? [listed('Prism of Belief, Diamond', PRISM)] : [],
        }),
    }).all({ ...ask, must: [COMET] }, upgradeRun);

    // The slot PoB has such a unique for goes first: the others can use up what is left.
    const forUniques = world.market.search.asked().filter(isForUniques);
    expect(JSON.stringify(forUniques[0]?.query)).toContain('"option":"jewel"');
    expect(answer.ok ? rowsOf(answer.value).join('\n') : '').toContain(
      'Jewel 32763: the best measured listing is',
    );
  });
});

describe('with no must line', () => {
  it('a unique whose lines vary is named as not measured by them, and is not counted as measured', async () => {
    const answer = await answerOf(jewelWorld({ rares: 10, uniques: 0 }), {});

    const rows = rowsOf(answer);
    expect(rows).toContain(
      'Not measured by their lines, which differ from copy to copy: Prism of Belief. Ask with the line you want in `must`',
    );
    expect(rows.join('\n')).toContain('Uniques that Path of Building knows: 1 of 2 measured');
  });
});

describe('a found unique', () => {
  /** Bloom beats the worn jewel, and the market holds it from 1 chaos, the first two copies clean. */
  const bloomWorld = (): UpgradeWorld => {
    const world = upgradeWorld([worn(SLOT, { type: 'Jewel' })], (text) => ({
      gain: text.includes('Bloom') ? 0.3 : 0,
    }));
    const { market } = world;
    list(market, { Bloom: 1 });
    const { listings } = corruptedFrom([1, 2, 3]);
    market.search.standing((ask) =>
      JSON.stringify(ask.query).includes('"name":"Bloom"')
        ? {
            ...corruptedFrom([1, 2, 3], 31),
            listings: listings.map((each, at) => ({
              ...each,
              item: { ...each.item, corrupted: at === 2 },
            })),
          }
        : page('rare', { total: 0 }),
    );
    return world;
  };

  it('has the price of copies that are not corrupted, what the corrupted ones ask by its own look, and the rule once', async () => {
    const world = bloomWorld();

    const text = rowsOf(await answerOf(world, CAP)).join('\n');

    expect(text).toMatch(
      /Unique Bloom, Sapphire: .*31 on the market for instant buyout; 1 divine .*; of copies that are not corrupted; corrupted copies from 3 chaos, 0\.3 divine;/u,
    );
    expect(text.split(CORRUPTED_RULE)).toHaveLength(2);
    expect(text).toContain('a corrupted copy of a unique above it can still be within it');
    expect(JSON.stringify(world.market.search.asked())).not.toContain('"corrupted"');
  });
});

describe('a must line that no item of the slot has', () => {
  it('is said in the first line and in place of the counts', async () => {
    const tea = '+9 to Tea';

    const rows = rowsOf(await answerOf(jewelWorld({ rares: 0, uniques: 0 }), { must: [tea] }));

    const said = `no item for ${SLOT} has "${tea}": Path of Building lists it for no item of this kind and on no unique, and the trade site found none`;
    expect(rows[0]).toBe(`${SLOT}: ${said}`);
    expect(rows).toContain(`Listings: ${said}`);
    expect(rows.join('\n')).not.toContain('found 0,');
  });

  it('is not said of a line that rares or a unique can have, though none is on sale', async () => {
    for (const [line, uniques] of [
      [LIFE, []],
      [COMET, UNIQUES],
    ] as const) {
      const world = jewelWorld({ rares: 0, uniques: 0 });
      const rows = rowsOf(await answerOf(world, { must: [line] }, { uniques }));
      expect(rows.join('\n')).not.toContain('no item for');
      expect(rows[0]).toContain('none of the 0 measured listings of 0 found');
    }
  });

  // PoB's lists leave some lines out, so the claim needs the site's word on rares above the budget too.
  it('is not said when rares above the budget have it', async () => {
    const world = jewelWorld({ rares: 0, uniques: 0, dear: 5 });

    const answer = await answerOf(world, { must: ['+9 to Tea'], ...CAP });

    const text = rowsOf(answer).join('\n');
    expect(text).not.toContain('no item for');
    expect(text).toContain('In the way was the budget: with it the site found 0, without it 5');
  });

  it('is not said before the site answered every search it rests on', async () => {
    const tea = { must: ['+9 to Tea'], ...CAP };
    const none = page('none', { total: 0 });
    for (const answers of [
      [none, refusal('other')],
      [none, none, refusal('other')],
    ]) {
      const world = jewelWorld({ rares: 0, uniques: 0 });
      world.market.search.next(...answers);
      expect(rowsOf(await answerOf(world, tea)).join('\n')).not.toContain('no item for');
    }

    const world = jewelWorld({ rares: 0, uniques: 0 });
    const end = rowsOf(await answerOf(world, tea)).join('\n');
    const live = world.told.slice(0, -1).map((soFar) => rowsOf(soFar).join('\n'));
    expect(end).toContain('no item for');
    expect(live.filter((text) => text.includes('no item for'))).toEqual([]);
  });
});
