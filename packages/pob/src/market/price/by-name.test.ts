// @layer unit. S42 R23, R32, R33, R40, AC14, AC20: prices by name at no search, what each match is worth, and the price of an anoint.
import { AgentNinjaPricesAnswerSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { refusal, type FakeMarket } from '../market.testkit.ts';
import type { NinjaAsk } from '../port.ts';
import { anointPrice } from './anoint.ts';
import { priceText } from './answer.ts';
import { priceByName } from './by-name.ts';
import { priceOne } from './one-item.ts';
import { headhunter, itemOf, list, NOW_MS, priceDesk } from './price.testkit.ts';

const goods = (market: FakeMarket, names: readonly string[]): void => {
  market.names.standing(() => ({
    ok: true,
    names: names.map((name) => ({ name, refName: name, kind: 'item', bases: [] })),
  }));
};

describe('a good of the currency exchange', () => {
  it('is priced by name with 0 searches and says where it is sold', async () => {
    const { market, asker, desk, signal } = priceDesk();

    const support = await priceOne({ kind: 'good', name: "Ahn's Citadel", level: 1 }, desk, signal);
    const uncut = await priceOne(
      { kind: 'good', name: 'Uncut Skill Gem', level: 20 },
      desk,
      signal,
    );

    expect([support, uncut]).toMatchObject([
      { kind: 'priced', divine: 0.06119, small: { currency: 'exalted' } },
      { kind: 'priced', divine: 7.97, source: { soldOn: 'currency-exchange' } },
    ]);
    expect(priceText(uncut, NOW_MS)).toContain(
      'source: poe.ninja, sold on the in-game currency exchange, not on the trade site',
    );
    expect(asker.spend()).toEqual({ searches: 0, fetches: 0 });
    expect(market.calls()).toMatchObject({ search: 0, price: 0 });
  });

  it('that poe.ninja does not list is not priced, and still not searched', async () => {
    const { market, desk, signal } = priceDesk();

    const price = await priceOne({ kind: 'good', name: 'Uncut Skill Gem', level: 2 }, desk, signal);

    expect(price).toEqual({
      kind: 'not-priced',
      code: 'not-listed',
      text: 'poe.ninja lists no Uncut Skill Gem',
    });
    expect(market.calls().price).toBe(0);
  });

  it('listed at 0 is not worth nothing: it has no price', async () => {
    const { market, desk, signal } = priceDesk();
    list(market, { 'Iron Rune': 0 });

    const price = await priceOne({ kind: 'good', name: 'Iron Rune' }, desk, signal);

    expect(priceText(price, NOW_MS)).toBe(
      'not priced: poe.ninja gives no price in divine for Iron Rune',
    );
  });
});

describe('a unique with a line nothing maps', () => {
  it('is priced by name and the line is named', async () => {
    const { market, desk, signal } = priceDesk();
    list(market, { Headhunter: 300 });
    const line = 'When you kill a Rare monster, you gain its Modifiers for 60 seconds';
    market.itemFilters.next({
      ok: true,
      game: 'poe2',
      stats: [],
      unmapped: [{ line, kind: 'explicit', reason: 'unmapped-lines' }],
    });

    const price = await priceOne({ kind: 'item', item: headhunter() }, desk, signal);

    expect(price).toMatchObject({
      kind: 'priced',
      divine: 300,
      certainty: { kind: 'sure' },
      notSearched: [{ line, kind: 'explicit', reason: 'unmapped-lines' }],
    });
    expect(priceText(price, NOW_MS)).toContain(`lines not searched: "${line}" (unmapped-lines)`);
    expect(market.calls().price).toBe(0);
  });
});

/** A pass of PoE1 that has one line of the unique, of this variant. */
const listVariant = (market: FakeMarket, variant: string): void => {
  market.ninja.standing(({ items }: NinjaAsk) =>
    AgentNinjaPricesAnswerSchema.parse({
      ok: true,
      league: 'Allflame',
      fetchedAt: '2026-08-06T07:06:40.000Z',
      prices: items.map(({ key }) => ({
        key,
        divine: 2,
        chaos: 400,
        variant,
        listingCount: null,
        match: 'exact',
        candidates: [],
      })),
    }),
  );
};

/** Sockets as PoB writes them, one letter each, the linked ones in one word. */
const kingmaker = (sockets: string, slot = 'Weapon 1') =>
  itemOf([], {
    slot,
    name: 'Kingmaker',
    base: 'Despot Axe',
    rarity: 'UNIQUE',
    sockets: sockets
      .split(' ')
      .flatMap((linked, group) => Array.from(linked, (colour) => ({ colour, group }))),
  });

describe('a PoE1 unique with sockets', () => {
  it.each([
    ['RRRGGB', 'Weapon 1', 6],
    ['RRRGG B', 'Body Armour', 5],
    ['RR GGG B', 'Weapon 1 Swap', 3],
    ['', 'Body Armour', 0],
  ])('%j in %s is asked for with its biggest group of links', async (sockets, slot, links) => {
    const { market, desk, signal } = priceDesk('poe1');
    listVariant(market, 'Despot Axe');

    await priceOne({ kind: 'item', item: kingmaker(sockets, slot) }, desk, signal);

    expect(market.ninja.asked()[0]?.items).toMatchObject([{ name: 'Kingmaker', links }]);
  });

  it('is asked for with no links where poe.ninja knows none: another slot, and PoE2', async () => {
    const poe1 = priceDesk('poe1');
    const poe2 = priceDesk('poe2');
    listVariant(poe1.market, 'Despot Axe');

    await priceOne({ kind: 'item', item: kingmaker('RRRR', 'Gloves') }, poe1.desk, poe1.signal);
    const rune = itemOf([], { slot: 'Weapon 1', rarity: 'UNIQUE', sockets: [{ rune: null }] });
    await priceOne({ kind: 'item', item: rune }, poe2.desk, poe2.signal);

    const asked = [poe1, poe2].flatMap(({ market }) => market.ninja.asked()[0]?.items ?? []);
    expect(asked.map(({ kind, links }) => [kind, links])).toEqual([
      ['unique', undefined],
      ['unique', undefined],
    ]);
  });

  it.each([
    ['RRRGGB', 'Despot Axe, 6L', []],
    [
      'RRRGGB',
      'Despot Axe',
      ['poe.ninja lists none with 6 links: this is the price of one without them'],
    ],
    ['RRRG GB', 'Despot Axe', []],
  ])(
    '%s priced by the line %j warns only when its links are not in it',
    async (sockets, variant, warnings) => {
      const { market, desk, signal } = priceDesk('poe1');
      listVariant(market, variant);

      const price = await priceOne({ kind: 'item', item: kingmaker(sockets) }, desk, signal);

      expect(price).toMatchObject({ kind: 'priced', divine: 2, warnings });
    },
  );
});

describe('a match of poe.ninja', () => {
  it('is sure only when it is exact, and a guess names what was matched', async () => {
    const { desk, signal } = priceDesk();
    const crossbow = (base: string) =>
      itemOf([], { slot: 'Weapon 1', name: 'Rampart Raptor', base, rarity: 'UNIQUE' });

    const prices = await priceByName(
      [
        { key: 'a', kind: 'unique', item: crossbow('Tense Crossbow') },
        { key: 'b', kind: 'unique', item: crossbow('Siege Crossbow') },
      ],
      desk,
      signal,
    );

    expect([...prices].map(([key, p]) => [key, p.kind === 'priced' && p.certainty])).toEqual([
      ['a', { kind: 'sure' }],
      ['b', { kind: 'guess', match: 'name-only', matched: 'Tense Crossbow' }],
    ]);
  });

  it("of a PoE2 unique whose lines differ from copy to copy is a guess, and says it is any roll's price", async () => {
    const { market, desk, signal } = priceDesk();
    const name = 'Prism of Belief';
    const prism = itemOf(['+2 to Level of all Comet Skills'], {
      ...{ slot: 'Jewel 1', name, base: 'Diamond', rarity: 'UNIQUE' },
    });
    market.names.standing(() => ({
      ok: true,
      names: [{ name, refName: name, kind: 'unique', bases: ['Diamond'], linesVary: true }],
    }));
    market.itemFilters.standing(() => ({ ok: true, game: 'poe2', stats: [], unmapped: [] }));
    list(market, { [name]: 0.0034 });

    const price = await priceOne({ kind: 'item', item: prism }, desk, signal);

    expect(price).toMatchObject({
      divine: 0.0034,
      certainty: { kind: 'guess', match: 'any-roll' },
    });
    expect(priceText(price, NOW_MS)).toContain(
      'a guess (any-roll), priced as Prism of Belief of any roll, its worth is in its lines',
    );
  });

  it("of a PoE1 unique whose lines differ is sure: that door picks the line by the item's own text", async () => {
    const { market, desk, signal } = priceDesk('poe1');
    const name = 'Kingmaker';
    market.names.standing(() => ({
      ok: true,
      names: [{ name, refName: name, kind: 'unique', bases: ['Despot Axe'], linesVary: true }],
    }));
    listVariant(market, 'Despot Axe');

    const price = await priceOne({ kind: 'item', item: kingmaker('RRR') }, desk, signal);

    expect(price).toMatchObject({ divine: 2, certainty: { kind: 'sure' } });
  });

  it('by a name two goods share is a guess', async () => {
    const { market, desk, signal } = priceDesk();
    goods(market, ['Maelström Rune', 'Maelstrom Rune']);
    list(market, { 'Maelström Rune': 2 });

    const price = await priceOne({ kind: 'good', name: 'Maelstrom Rune' }, desk, signal);

    expect(price).toMatchObject({
      divine: 2,
      certainty: {
        kind: 'guess',
        match: 'shared-name',
        matched: 'Maelström Rune or Maelstrom Rune',
      },
    });
  });

  it('is asked 200 items a call, and a refusal stands at every item, never a search', async () => {
    const { market, desk, signal } = priceDesk();
    const asks = Array.from(
      { length: 201 },
      (_, i) => ({ key: String(i), kind: 'good', name: `Rune ${String(i)}` }) as const,
    );
    market.ninja.next(refusal('other'));

    const prices = await priceByName(asks, desk, signal);

    expect(market.ninja.asked().map(({ items }) => items.length)).toEqual([200, 1]);
    expect(prices.size).toBe(201);
    expect(prices.get('0')).toMatchObject({ code: 'refused', text: 'archive unreachable' });
    expect(prices.get('200')).toMatchObject({ code: 'not-listed' });
  });
});

describe('an anoint', () => {
  it("is the sum of its recipe's goods", async () => {
    const { market, desk, signal } = priceDesk();
    goods(market, ['Liquid Paranoia', 'Diluted Liquid Ire', 'Sapphire']);
    list(market, { 'Liquid Paranoia': 0.5, 'Diluted Liquid Ire': 0.25, Sapphire: 9 });

    const price = await anointPrice(['Paranoia', 'Ire', 'Ire'], desk, signal);

    expect(price).toMatchObject({
      divine: 1,
      small: { amount: 800, currency: 'exalted' },
      certainty: {
        kind: 'calculated',
        from: 'Liquid Paranoia + Diluted Liquid Ire + Diluted Liquid Ire',
      },
    });
  });

  it('means the plain good of a word, and the Ancient one only by a word that begins so', async () => {
    const { market, desk, signal } = priceDesk();
    goods(market, ['Ancient Liquid Paranoia', 'Liquid Paranoia']);
    list(market, { 'Ancient Liquid Paranoia': 3, 'Liquid Paranoia': 0.5 });

    const plain = await anointPrice(['Paranoia'], desk, signal);
    const ancient = await anointPrice(['AncientLiquidParanoia'], desk, signal);

    expect([plain, ancient]).toMatchObject([{ divine: 0.5 }, { divine: 3 }]);
  });

  it('means only a Liquid good, never another one that ends with the word', async () => {
    const { market, desk, signal } = priceDesk();
    const core = "Tzamoto's Soul Core of Ferocity";
    goods(market, ['Potent Liquid Ferocity', core]);
    list(market, { 'Potent Liquid Ferocity': 0.5, [core]: 3 });

    const price = await anointPrice(['Ferocity'], desk, signal);

    expect(price).toMatchObject({ divine: 0.5, certainty: { from: 'Potent Liquid Ferocity' } });
  });

  it.each([
    [null, 'the active tree names no recipe'],
    [['Envy'], 'no good poe.ninja lists ends with Envy'],
    [['Despair'], 'no good poe.ninja lists ends with Despair'],
    [['Ferocity'], 'Ferocity fits Potent Liquid Ferocity and Liquid Ferocity'],
  ])('with the recipe %j has no price, and says why', async (recipe, why) => {
    const { market, desk, signal } = priceDesk();
    const listed = ['Potent Liquid Ferocity', 'Liquid Ferocity', 'Ancient Liquid Despair'];
    goods(market, [...listed, 'Liquid Envy']);
    list(market, Object.fromEntries(listed.map((name) => [name, 1])));

    const price = await anointPrice(recipe, desk, signal);

    expect(price).toEqual({
      kind: 'not-priced',
      code: 'recipe-unknown',
      text: `price of the anoint unknown: ${why}`,
    });
  });

  it('and a good of PoE1 are not priced: the door is named, never the good called unlisted', async () => {
    const { desk, signal } = priceDesk('poe1');
    const why = "the daemon's poe.ninja door holds no exchange goods of PoE1";

    const anoint = await anointPrice(['GoldenOil'], desk, signal);
    const oil = await priceOne({ kind: 'good', name: 'Golden Oil' }, desk, signal);

    expect(anoint).toMatchObject({ text: `price of the anoint unknown: ${why}` });
    expect(oil).toMatchObject({ code: 'not-listed', text: `no price for Golden Oil: ${why}` });
  });
});
