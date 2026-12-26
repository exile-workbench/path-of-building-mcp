// @layer unit. The price of a whole build over the recorded market: what is summed, what is shown, what is left out and what a repeat pays.
import { describe, expect, it } from 'vitest';
import { gem, group } from '../../answers/answers.testkit.ts';
import type { EquippedItem, Gem, SkillGroup } from '../../engine/protocol.ts';
import { recordedPrice, refusal, type FakeMarket } from '../market.testkit.ts';
import type { ItemPrice } from '../types.ts';
import { SPEND_LIMITS } from '../types.ts';
import { anointPrice } from './anoint.ts';
import { CORRUPTED_RULE } from './answer.ts';
import { buildPriceRows, priceBuild, totalOf, type BuildPrice } from './build-total.ts';
import { priceByName } from './by-name.ts';
import { corruptedCopies } from './corrupted-copies.ts';
import { priceOne } from './one-item.ts';
import { corruptedFrom, headhunter, itemOf, list, NOW_MS, priceDesk } from './price.testkit.ts';

const LIFE = '+40 to maximum Life';
/** The line of the recorded belt no filter holds. */
const STEALS = 'When you kill a Rare monster, you gain its Modifiers for 60 seconds';

type Over = Parameters<typeof itemOf>[1];

const rare = (slot: string, over: Over = {}): EquippedItem =>
  itemOf([LIFE], { slot, name: `Doom ${slot}`, id: `rare ${slot}`, ...over });

const rares = (count: number): readonly EquippedItem[] =>
  Array.from({ length: count }, (_, at) => rare(`Jewel ${String(at + 1)}`));

const support = (name: string): Gem => ({ ...gem(name), support: true, level: 1 });

const ANOINTED = { text: 'Allocates Blur', section: 'enchant', understood: true } as const;
const LINE = { text: LIFE, section: 'explicit', understood: true } as const;

/** A market whose price door takes 5 searches for an item and answers the same copy from its archive after that. */
const stand = (market: FakeMarket): void => {
  const paid = new Set<string>();
  market.itemFilters.standing(({ rarity }) => ({
    ok: true,
    stats: [
      { lines: [LIFE], filters: [{ id: 'explicit.stat_1', value: { min: 1 } }], kind: 'explicit' },
    ],
    unmapped: rarity === 'unique' ? [{ line: STEALS, kind: 'explicit' }] : [],
  }));
  market.price.standing(({ form, maxAgeMinutes }) => {
    const copy = JSON.stringify(form);
    // The recorded replay is 30 minutes old.
    const isPaid = paid.has(copy) && maxAgeMinutes >= 30;
    paid.add(copy);
    return {
      ...recordedPrice('poe2', isPaid ? 'replayed' : 'ringExalted'),
      spend: { searches: isPaid ? 0 : 5, fetches: 0 },
    };
  });
};

type Things = Partial<Parameters<typeof priceBuild>[0]>;

/** One `price all` of a build, with an asker and a spend of its own. */
const command = (market?: FakeMarket) => {
  const run = priceDesk('poe2', SPEND_LIMITS.price.searches, market);
  const { desk, asker } = run;
  const steps: string[] = [];
  const all = async (things: Things): Promise<BuildPrice> =>
    priceBuild({
      game: 'poe2',
      items: [],
      gems: [],
      recipes: new Map(),
      byName: async (asks, signal) => priceByName(asks, desk, signal),
      one: async (item, signal) => priceOne({ kind: 'item', item }, desk, signal),
      corrupted: async (item, signal) => corruptedCopies(item, desk, signal),
      anoint: async (recipe, signal) => anointPrice(recipe, desk, signal),
      spend: asker.spend,
      report: (step) => {
        steps.push(step);
      },
      ready: () => undefined,
      signal: new AbortController().signal,
      ...things,
    });
  return { market: run.market, steps, all };
};

const market = (divines: Readonly<Record<string, number>> = {}) => {
  const first = command();
  stand(first.market);
  first.market.search.standing(() => corruptedFrom([5, 7], 40));
  list(first.market, divines);
  return first;
};

const textOf = (price: BuildPrice): string => buildPriceRows(price, NOW_MS).join('\n');
const names = (parts: readonly { readonly name: string }[]): readonly string[] =>
  parts.map(({ name }) => name);
/** Whether each part has a price, by its name. */
const reached = ({ parts }: BuildPrice): readonly (readonly [string, string])[] =>
  parts.map(({ name, price }) => [name, price.kind === 'priced' ? 'priced' : price.code]);

describe('an item with no price', () => {
  it('reads not priced with the reason and no number', async () => {
    const t = market();
    t.market.price.next(recordedPrice('poe2', 'noMarket'));

    const price = await t.all({ items: [rare('Ring 1'), rare('Ring 2')] });

    const { sure, leftOut } = totalOf(price.parts);
    expect(names(sure)).toEqual(['Ring 2: Doom Ring 2, Gold Ring']);
    expect(leftOut[0]?.price).not.toHaveProperty('divine');
    expect(textOf(price)).toContain(
      '3. Left out: 1 thing, in no sum: Ring 1: Doom Ring 1, Gold Ring',
    );
    expect(textOf(price)).toMatch(
      /Left out:\n- not priced: nothing comparable is listed: Ring 1: Doom Ring 1, Gold Ring$/u,
    );
  });
});

const wholeBuild = (): { items: readonly EquippedItem[]; gems: readonly SkillGroup[] } => ({
  items: [
    rare('Ring 1'),
    headhunter(),
    rare('Body Armour', { base: 'Silk Robe', sockets: [{ rune: 'Iron Rune' }, { rune: null }] }),
  ],
  gems: [
    group([
      { ...gem('Fireball'), level: 19, quality: 20 },
      support("Ahn's Citadel"),
      support('Ice Bite'),
    ]),
    { ...group([gem('Flame Wall')]), position: 2, grantedBy: 'Silk Robe' },
  ],
});

describe('the total', () => {
  it('is three lines that cover every item and gem of the active set', async () => {
    const t = market({
      Headhunter: 300,
      "Ahn's Citadel": 0.5,
      'Iron Rune': 0.01,
      'Uncut Skill Gem (Level 19)': 2,
      'Uncut Spirit Gem (Level 19)': 3,
    });

    const price = await t.all(wholeBuild());

    const total = totalOf(price.parts);
    expect(names(total.sure)).toEqual([
      'Body Armour: Doom Body Armour, Silk Robe',
      'Ring 1: Doom Ring 1, Gold Ring',
      'Belt: Headhunter, Heavy Belt',
      "Ahn's Citadel level 1, group 1",
    ]);
    expect(names(total.guessed)).toEqual(['Fireball level 19, quality 20, group 1']);
    expect(names(total.leftOut)).toEqual([
      'Ice Bite level 1, group 1',
      'Flame Wall level 20, group 2',
    ]);
    expect(names(total.shown)).toEqual(['Iron Rune in Body Armour']);
    expect(textOf(price).split('\n').slice(0, 5)).toEqual([
      'Price of the build, 7 things in three parts that share none:',
      '1. Sure: 300.61 divine (240,480 exalted) for 4 things, 1 thing of it with lines the price does not count',
      '2. Guessed or calculated: 2 divine (1,600 exalted) for 1 thing',
      '3. Left out: 2 things, in no sum: Ice Bite level 1, group 1; Flame Wall level 20, group 2',
      'Searches spent: 11 of at most 60',
    ]);
  });

  it('of a build that holds nothing says so, and asks nobody', async () => {
    const t = market();

    const price = await t.all({});

    expect(textOf(price)).toBe(
      'The active sets hold no item and no gem: there is nothing to price',
    );
    expect(Object.values(t.market.calls()).every((calls) => calls === 0)).toBe(true);
  });
});

describe('a price that ends early', () => {
  it('names what is left and the repeat spends nothing on the rest', async () => {
    const first = market();
    const items = rares(13);

    const price = await first.all({ items });

    expect(reached(price).filter(([, kind]) => kind !== 'priced')).toEqual([
      ['Jewel 12: Doom Jewel 12, Gold Ring', 'not-reached'],
      ['Jewel 13: Doom Jewel 13, Gold Ring', 'not-reached'],
    ]);
    expect(textOf(price)).toContain('The same call again goes on with what was not reached');

    const again = await command(first.market).all({ items });

    expect(reached(again).every(([, kind]) => kind === 'priced')).toBe(true);
    expect(again.spend.searches).toBe(10);
    expect(textOf(again)).toContain('source: archive');
  });

  it('by a cancel in the middle keeps what is finished, and the repeat pays only for the rest', async () => {
    const first = market();
    const items = rares(4);
    const cancel = new AbortController();
    const door = first.market.price.hold();
    const running = first.all({ items, signal: cancel.signal });
    await expect.poll(door.waiting).toBe(1);
    door.letGo();
    await expect.poll(() => first.market.calls().price).toBe(2);
    cancel.abort(new Error('cancelled'));

    const price = await running;

    expect(reached(price).map(([, kind]) => kind)).toEqual([
      'priced',
      'not-reached',
      'not-reached',
      'not-reached',
    ]);
    expect(price).toMatchObject({ run: 'ended', spend: { searches: 5 } });
    expect(textOf(price)).toContain('a search that was under way then is not in this count');
    expect(first.market.calls().price).toBe(2);

    door.open();
    const again = await command(first.market).all({ items });

    // The fake archive holds the search that was under way too, as the daemon's does once the site answered it.
    expect(again.spend.searches).toBe(10);
    expect(reached(again).every(([, kind]) => kind === 'priced')).toBe(true);
  });

  it('counts a rare whose price stands on lower rolls with the guesses, never with the sure ones (S4 R13)', async () => {
    const t = market();
    t.market.price.standing(() => ({
      ...recordedPrice('poe2', 'ringExalted'),
      lowerRolls: [{ text: '+2 to Level of all Comet Skills', min: 1 }],
    }));

    const total = totalOf((await t.all({ items: rares(1) })).parts);

    expect(total.sure).toEqual([]);
    expect(total.guessed.map(({ price }) => price.certainty.kind)).toEqual(['guess']);
  });

  it('before its first call asks nobody and leaves every thing out', async () => {
    const t = market({ Headhunter: 300 });

    const price = await t.all({ ...wholeBuild(), signal: AbortSignal.abort(new Error('gone')) });

    expect(totalOf(price.parts).sure).toEqual([]);
    expect(totalOf(price.parts).leftOut).toHaveLength(8);
    expect(t.market.calls()).toMatchObject({ ninja: 0, price: 0 });
  });

  it('by a fault of the port is a fault, never a price', async () => {
    const t = market();
    const fault = new Error('a fault');

    await expect(
      t.all({ items: rares(1), one: async () => Promise.reject(fault) }),
    ).rejects.toThrow(fault);
  });
});

describe('runes, gems and anoints', () => {
  const socketed = {
    sockets: [{ rune: 'Iron Rune' }, { rune: 'Iron Rune' }],
    lines: [LINE, ANOINTED],
  } as const;

  it('are shown, marked or named as the rules say', async () => {
    const t = market({ Headhunter: 300, 'Iron Rune': 0.25, 'Uncut Skill Gem (Level 20)': 8 });

    const price = await t.all({
      items: [rare('Amulet', socketed), { ...headhunter(), sockets: socketed.sockets }],
      gems: [group([gem('Fireball')])],
    });

    const total = totalOf(price.parts);
    // Inside the searched item they are shown, inside the unique they are added.
    expect(names(total.shown)).toEqual(['Iron Rune in Amulet', 'anoint Blur on Amulet']);
    expect(total.sure.map(({ name, copies }) => [name, copies])).toEqual([
      ['Amulet: Doom Amulet, Gold Ring', 1],
      ['Belt: Headhunter, Heavy Belt', 1],
      ['Iron Rune in Belt', 2],
    ]);
    const text = textOf(price);
    expect(text).toContain('1. Sure: 300.55 divine');
    expect(text).toContain('- Iron Rune in Amulet, x2, each: 0.25 divine');
    expect(text).toContain('anoint Blur on Amulet: not priced: price of the anoint unknown: ');
    expect(text).toContain('calculated from Uncut Skill Gem (Level 20)');
  });

  it('an anoint with its recipe is priced by its goods', async () => {
    const t = market({ 'Liquid Ire': 0.5 });
    t.market.names.standing(() => ({
      ok: true,
      names: [{ name: 'Liquid Ire', refName: 'Liquid Ire', kind: 'item', bases: [] }],
    }));

    const { parts } = await t.all({
      items: [rare('Amulet', socketed)],
      recipes: new Map([['Blur', ['Ire', 'Ire', 'Ire']]]),
    });

    expect(parts.find(({ name }) => name.startsWith('anoint'))).toMatchObject({
      price: { divine: 1.5 },
      counted: false,
    });
  });

  it('a level 20/20 gem of PoE1 and a plain one are two prices, one past 20 is asked as corrupted', async () => {
    const t = market();
    const asked: unknown[] = [];
    const known = await priceOne(
      { kind: 'text', itemText: 'any' },
      priceDesk('poe2').desk,
      new AbortController().signal,
    );

    const dearer = await priceOne(
      { kind: 'good', name: 'Uncut Skill Gem', level: 20 },
      priceDesk('poe2').desk,
      new AbortController().signal,
    );

    const price = await t.all({
      game: 'poe1',
      gems: [
        group([
          { ...gem('Cyclone'), quality: 20 },
          gem('Cyclone'),
          { ...gem('Cyclone'), level: 21, quality: 20 },
          { ...support('Empower'), level: 3 },
          { ...gem('Cyclone'), count: 3 },
        ]),
      ],
      byName: async (asks) => {
        asked.push(...asks);
        const priced = asks.map((ask): [string, ItemPrice] => [
          ask.key,
          ask.kind === 'gem' && ask.quality === 20 ? dearer : known,
        ]);
        return Promise.resolve(new Map(priced));
      },
    });

    const gemAsk = { kind: 'gem', name: 'Cyclone', level: 20, quality: 0, corrupted: false };
    expect(asked).toMatchObject([
      { ...gemAsk, quality: 20 },
      gemAsk,
      { ...gemAsk, level: 21, quality: 20, corrupted: true },
      { ...gemAsk, name: 'Empower Support', level: 3 },
    ]);
    expect(price.parts.slice(0, 2).map((part) => part.price)).toEqual([dearer, known]);
    // Two gems of one kind are two things, and PoB's count of a gem is none.
    expect(price.parts.map(({ copies }) => copies)).toEqual([1, 1, 1, 1, 1]);
  });

  it('a gem past the uncut ones, one with no name and a refused table each say why', async () => {
    const t = market({ 'Uncut Skill Gem (Level 20)': 8 });

    const past = await t.all({ gems: [group([{ ...gem('Spark'), level: 21 }, gem('')])] });
    t.market.ninja.next(refusal('other'));
    const refused = await t.all({ gems: [group([gem('Spark'), support('Ice Bite')])] });

    expect(textOf(past)).toContain(
      'not priced: poe.ninja lists no Uncut Skill Gem of level 21, what it is cut from: Spark level 21, group 1',
    );
    expect(textOf(past)).toContain(
      'not priced: Path of Building gives it no name: a gem with no name',
    );
    expect(textOf(refused)).toContain(
      'not priced: archive unreachable: Spark level 20, group 1; Ice Bite level 1, group 1',
    );
  });
});

describe('an item that stands twice', () => {
  it('in two rings is two copies of one price, in both weapon sets one with its runes once', async () => {
    const t = market({ 'Iron Rune': 0.25, Headhunter: 2 });
    const ring = { ...headhunter(), id: 'unique', slot: 'Ring 1' };
    const bow = rare('Weapon 1', { id: 'bow', sockets: [{ rune: 'Iron Rune' }] });

    const { parts, spend } = await t.all({
      items: [ring, { ...ring, slot: 'Ring 2' }, bow, { ...bow, slot: 'Weapon 1 Swap' }],
    });

    expect(parts.map(({ name, copies }) => [name, copies])).toEqual([
      ['Weapon 1 and Weapon 1 Swap: Doom Weapon 1, Gold Ring', 1],
      ['Iron Rune in Weapon 1', 1],
      ['Ring 1 and Ring 2: Headhunter, Heavy Belt', 2],
    ]);
    expect(textOf({ parts, spend, run: 'whole' })).toContain('1. Sure: 4.05 divine');
    expect(t.market.calls().price).toBe(1);
  });
});

describe('uniques of PoE2 in a build', () => {
  it('stand with what their corrupted copies ask, and the rule is said once', async () => {
    const t = market({ Headhunter: 300, Mageblood: 200 });
    const other = { ...headhunter(), id: 'other', name: 'Mageblood', slot: 'Belt 2' };

    const price = await t.all({ items: [headhunter(), other] });

    const text = textOf(price);
    expect(
      text.split(
        'corrupted copies from 5 chaos, 0.5 divine, the 2 cheapest up to 7 chaos, 0.7 divine (40 listed)',
      ),
    ).toHaveLength(3);
    expect(text.split(CORRUPTED_RULE)).toHaveLength(2);
    expect(text).toContain('1. Sure: 500 divine');
    expect(price.spend.searches).toBe(2);
  });

  it('that are corrupted are priced by a search of their own kind, never by the price of the others', async () => {
    const t = market({ Headhunter: 300 });

    const { parts } = await t.all({ items: [{ ...headhunter(), states: ['corrupted'] }] });

    expect(parts).toMatchObject([
      { price: { source: { kind: 'trade' }, copies: { of: 'corrupted' } } },
    ]);
    expect(t.market.calls()).toMatchObject({ price: 1, search: 0 });
  });

  it('whose corrupted copies the searches ran out before leave the answer open: the same call goes on', async () => {
    const names = Array.from({ length: 6 }, (_, at) => `Unique ${String(at)}`);
    const t = market(Object.fromEntries(names.map((name) => [name, 1])));
    const uniques = names.map((name) => ({ ...headhunter(), id: name, slot: name, name }));

    const cut = await t.all({ items: [...uniques, ...rares(11)] });
    const whole = await market({ 'Unique 0': 1 }).all({ items: uniques.slice(0, 1) });

    expect(textOf(cut)).toContain('3. Left out: nothing');
    expect(textOf(cut)).toContain('The same call again goes on with what was not reached');
    expect(textOf(whole)).not.toContain('The same call again');
  });

  it('wait for the rares, which have no price without a search', async () => {
    const t = market({ Headhunter: 300 });

    const price = await t.all({ items: [headhunter(), ...rares(11)] });

    expect(price.spend.searches).toBe(56);
    expect(t.steps.at(-1)).toBe('asking for corrupted copies: Belt: Headhunter, Heavy Belt');
  });
});

describe('a unique poe.ninja does not list', () => {
  it('is searched, and what is bought with it is not added', async () => {
    const t = market({ 'Iron Rune': 0.25 });

    const price = await t.all({ items: [{ ...headhunter(), sockets: [{ rune: 'Iron Rune' }] }] });

    expect(price.parts).toMatchObject([
      { price: { source: { kind: 'trade' } }, counted: true },
      { counted: false },
    ]);
    // 5 for the item itself and one for its corrupted copies.
    expect(price.spend.searches).toBe(6);
  });
});

describe('14 rare items', () => {
  it('stop before the item that could pass 60 searches and name the 3 left out', async () => {
    const t = market();
    const ring = rare('Ring 1');

    const price = await t.all({ items: [ring, ...rares(12), rare('Body Armour')] });

    const text = textOf(price);
    expect(price.spend.searches).toBe(55);
    expect(text).toContain('Searches spent: 55 of at most 60');
    expect(text).toContain(
      '3. Left out: 3 things, in no sum: Jewel 10: Doom Jewel 10, Gold Ring; Jewel 11: Doom Jewel 11, Gold Ring; Jewel 12: Doom Jewel 12, Gold Ring',
    );
    expect(text).toContain(
      '- not priced: not reached, the searches ran out before it: ask again: ',
    );
    // The body goes first, whatever its place in PoB's order.
    expect(t.steps[0]).toBe('searching item 1 of 14: Body Armour: Doom Body Armour, Gold Ring');
    expect(t.steps).toHaveLength(11);
    expect(t.market.calls().price).toBe(11);
  });
});
