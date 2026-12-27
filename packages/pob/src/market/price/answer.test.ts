// @layer unit. A searched price with its source, time, league and the lines it does not count; a price from the archive; a handle; and no price, always with its reason.
import { ChaosSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { LineMark } from '../../engine/protocol.ts';
import { recordedPrice, refusal } from '../market.testkit.ts';
import { handleText, priceText } from './answer.ts';
import { priceHandle, priceOne } from './one-item.ts';
import {
  DEAR_REASON,
  dearCopies,
  headhunter,
  itemOf,
  NOW_MS,
  priceDesk,
  stored,
} from './price.testkit.ts';

const MINUTE = 60_000;
const LIFE = '+40 to maximum Life';
const VEILED = 'Desecrated Prefix';
const GHOST = 'Your Spells are cast by a friendly ghost';
const NO_FILTERS = { ok: true, game: 'poe2', stats: [], unmapped: [] } as const;
/** The recorded ring: one line with a filter, two with none. */
const ring = () => itemOf([LIFE, VEILED, GHOST]);

describe('a printed price', () => {
  it('carries league, source, time and the lines not searched', async () => {
    const { market, desk, signal } = priceDesk();

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);
    const text = priceText(price, NOW_MS);

    expect(text).toContain('0.05 divine (40 exalted); sure; source: trade, rests on 20 asks');
    expect(text).toContain('league Forbidden Rites; priced 2026-08-06 12:00 UTC, just now');
    expect(text).toContain(
      `lines not searched: "${VEILED}" (unrevealed); "${GHOST}" (unmapped-lines)`,
    );
    expect(text).toContain('tiers unknown');
    expect(market.itemCopy.asked()[0]?.leaveOut).toEqual([VEILED, GHOST]);
    expect(market.price.asked()[0]?.form).toEqual({
      kind: 'text',
      itemText: `Rune Loop\nGold Ring\n${LIFE}`,
    });
  });

  it('of a unique poe.ninja does not list is searched, and names the lines with a filter nobody sends', async () => {
    const { market, desk, signal } = priceDesk();

    const price = await priceOne({ kind: 'item', item: headhunter() }, desk, signal);

    expect(price).toMatchObject({ kind: 'priced', source: { kind: 'trade' } });
    expect(market.ninja.asked()).toHaveLength(1);
    expect(price.kind === 'priced' && price.notSearched?.map(({ line }) => line)).toEqual(
      headhunter().lines.map(({ text }) => text),
    );
    expect(market.itemCopy.asked()[0]?.leaveOut).toEqual([]);
  });

  it('of PoE1 stands in divine and chaos', async () => {
    const { desk, signal } = priceDesk('poe1');

    const price = await priceOne({ kind: 'text', itemText: 'a copied ring' }, desk, signal);

    expect(price).toMatchObject({
      divine: 0.6,
      small: { amount: 120, currency: 'chaos' },
      league: 'Allflame',
      notSearched: null,
      source: { kind: 'trade', asks: 9, band: { low: 0.6 } },
    });
    expect(priceText(price, NOW_MS)).toContain('lines not searched: not known');
  });
});

describe('a price under its band', () => {
  it('is said to be the second cheapest ask, the band what a seller who can wait asks', async () => {
    const { market, desk, signal } = priceDesk();
    const answer = recordedPrice('poe2', 'ringExalted');
    const band = { low: ChaosSchema.parse(10.67), high: ChaosSchema.parse(21.34) };
    market.price.next({ ...answer, band });

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);

    expect(priceText(price, NOW_MS)).toContain(
      '0.05 divine (40 exalted); sure; source: trade, rests on 20 asks as the second cheapest, a seller who can wait asks from 1 to 2 divine; league',
    );
  });
});

describe('a price from the archive', () => {
  it('says so with the time of its run', async () => {
    const { market, desk, signal } = priceDesk();
    market.price.next(recordedPrice('poe2', 'replayed'));

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);

    expect(price).toMatchObject({
      source: { kind: 'archive', asks: 20 },
      atMs: NOW_MS - 30 * MINUTE,
    });
    expect(priceText(price, NOW_MS)).toContain('source: archive');
    expect(priceText(price, NOW_MS)).toContain('2026-08-06 11:30 UTC, 30 minutes ago');
  });
});

describe('a copied text the door prices by the exchange', () => {
  it('names poe.ninja, the exchange and the time of its table', async () => {
    const { market, asker, desk, signal } = priceDesk();
    market.price.next(recordedPrice('poe2', 'uncutGemExchange'));

    const price = await priceOne({ kind: 'text', itemText: 'an uncut gem' }, desk, signal);

    expect(price).toMatchObject({
      divine: 1,
      source: { kind: 'poe.ninja', soldOn: 'currency-exchange' },
      atMs: 1_791_756_000_000,
    });
    expect(asker.spend().searches).toBe(0);
  });
});

describe('a handle', () => {
  it("is priced without its own listing, the seller's price apart", async () => {
    const { market, desk, signal } = priceDesk();
    const listing = stored();

    const price = await priceHandle(listing, desk, signal);

    expect(market.price.asked()[0]?.form).toEqual({
      kind: 'listing',
      listingId: listing.listingId,
      item: listing.item,
      asked: listing.price,
    });
    expect(price).toMatchObject({
      seller: { price: { kind: 'comparable', divine: 2 }, seenAtMs: listing.seenAtMs },
      others: { kind: 'priced', small: { amount: 40, currency: 'exalted' } },
    });
    const [seller, others] = handleText(price, NOW_MS).split('\n');
    expect(seller).toBe(
      'asked by its seller: 1,522 exalted, 2 divine, seen 2026-08-06 11:44 UTC, 16 minutes ago, may be sold',
    );
    expect(others).toContain('what others ask for items like it: 0.05 divine (40 exalted)');
  });

  it("that was sold since keeps what its seller asked, and the door's own word stands beside it", async () => {
    const { market, desk, signal } = priceDesk();
    market.price.next({ ...refusal('other'), text: 'the listing is gone' });

    const text = handleText(await priceHandle(stored(), desk, signal), NOW_MS);

    expect(text).toContain(
      '1,522 exalted, 2 divine, seen 2026-08-06 11:44 UTC, 16 minutes ago, may be sold',
    );
    expect(text).toContain('what others ask for items like it: not priced: the listing is gone');
  });

  it('keeps the price of its seller when the others cannot be asked', async () => {
    const { market, desk, signal } = priceDesk();
    market.price.next(refusal('bank', { retryAfterS: 120 }));

    const price = await priceHandle(stored(), desk, signal);

    expect(handleText(price, NOW_MS)).toContain('1,522 exalted');
    expect(price.others).toMatchObject({ kind: 'not-priced', code: 'refused' });
  });
});

describe('identical copies asked for far more than similar items', () => {
  it("are no lack of asks: the door's own reason stands with the two groups", async () => {
    const { market, desk, signal } = priceDesk();
    market.price.next(dearCopies());

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);

    expect(price).toMatchObject({ kind: 'not-priced', code: 'identical-asks' });
    expect(priceText(price, NOW_MS)).toBe(
      `not priced: ${DEAR_REASON}; identical copies ask 4, 5, 10 divine, similar items 26 to 152 exalted, lines not searched: "${VEILED}" (unrevealed); "${GHOST}" (unmapped-lines)`,
    );
  });
});

describe('an item with no price', () => {
  it.each([
    { game: 'poe2', name: 'noMarket', code: 'no-market', why: 'nothing comparable is listed' },
    {
      game: 'poe1',
      name: 'floor',
      code: 'too-few-asks',
      why: 'no price from the asks found: mod unknown',
    },
    {
      game: 'poe1',
      name: 'noMods',
      code: 'nothing-to-search',
      why: 'no line of it can be searched',
    },
  ] as const)(
    "by the answer $name has the door's own reason and no number",
    async ({ game, name, code, why }) => {
      const { market, desk, signal } = priceDesk(game);
      market.price.next(recordedPrice(game, name));

      const price = await priceOne({ kind: 'text', itemText: 'a ring' }, desk, signal);

      expect(price).toMatchObject({ kind: 'not-priced', code });
      expect(priceText(price, NOW_MS)).toMatch(new RegExp(`^not priced: ${why}`, 'u'));
      expect(price).not.toHaveProperty('divine');
    },
  );

  it('is never worth nothing: an amount of 0 is no price', async () => {
    const { market, desk, signal } = priceDesk('poe1');
    const answer = recordedPrice('poe1', 'itemText');
    const { price } = answer;
    market.price.next({
      ...answer,
      divine: null,
      price: price === null ? null : { ...price, amount: ChaosSchema.parse(0) },
    });

    const none = await priceOne({ kind: 'text', itemText: 'a ring' }, desk, signal);

    expect(none).toMatchObject({ kind: 'not-priced', code: 'refused' });
  });

  it('whose every line has no filter is not searched for', async () => {
    const { market, desk, signal } = priceDesk();
    market.itemFilters.next({
      ok: true,
      game: 'poe2',
      stats: [],
      unmapped: [{ line: GHOST, kind: 'explicit', reason: 'unmapped-lines' }],
    });

    const price = await priceOne({ kind: 'item', item: itemOf([GHOST]) }, desk, signal);

    expect(price).toEqual({
      kind: 'not-priced',
      code: 'nothing-to-search',
      text: `no line of it can be searched: "${GHOST}"`,
    });
    expect(market.calls().price).toBe(0);
  });

  it.each([
    {
      what: 'a flask with no modifier',
      rarity: 'MAGIC',
      lines: [],
      said: 'Path of Building holds no modifier of it',
    },
    {
      what: 'a unique with no modifier',
      rarity: 'UNIQUE',
      lines: [],
      said: 'Path of Building holds no modifier of it',
    },
    {
      what: 'a unique of one enchantment',
      rarity: 'UNIQUE',
      lines: [{ text: LIFE, section: 'enchant', understood: true }],
      said: `"${LIFE}" is no modifier`,
    },
    {
      what: 'a wand of one granted skill',
      rarity: 'UNIQUE',
      lines: [{ text: 'Grants Skill: Level 18 Bone Blast', section: 'implicit', understood: true }],
      said: '"Grants Skill: Level 18 Bone Blast" is no modifier',
    },
  ])('of $what says what is missing and costs no search', async ({ rarity, lines, said }) => {
    const { market, desk, signal } = priceDesk();
    market.itemFilters.standing(() => ({ ok: true, game: 'poe2', stats: [], unmapped: [] }));
    const item = itemOf([], { name: 'Headhunter', base: 'Heavy Belt', rarity, lines });

    const price = await priceOne({ kind: 'item', item }, desk, signal);

    expect(price).toEqual({
      kind: 'not-priced',
      code: 'nothing-to-search',
      text: `${said}, and the price check knows an item by its modifiers`,
    });
    expect(market.calls()).toMatchObject({ price: 0, itemCopy: 0 });
  });

  it('of a normal item is asked by its base', async () => {
    const { market, desk, signal } = priceDesk();

    await priceOne({ kind: 'item', item: itemOf([], { rarity: 'NORMAL' }) }, desk, signal);

    expect(market.calls().price).toBe(1);
  });

  it('of a unique no table holds names the cause when the door refuses it, and only then', async () => {
    const { market, desk, signal } = priceDesk();
    const item = { ...headhunter(), name: 'Headhunter for bosses' };
    const said = (text: string) =>
      `the item tables hold no unique "Headhunter for bosses": it was renamed in Path of Building, or is newer than they are (${text})`;
    const unread = refusal('other');
    const busy = refusal('bank');
    const priced = async (answer: ReturnType<typeof refusal> | typeof NO_FILTERS) => {
      market.itemFilters.standing(() => answer);
      return priceOne({ kind: 'item', item }, desk, signal);
    };

    const refused = await priced(unread);
    const held = await priced(busy);
    const read = await priced(NO_FILTERS);

    expect(refused).toMatchObject({ code: 'refused', text: said(unread.text) });
    expect(held).toMatchObject({ code: 'refused', text: busy.text });
    expect(read).toMatchObject({ kind: 'priced' });
  });

  it('that the searches did not reach says ask again', async () => {
    const { market, desk, signal } = priceDesk('poe2', 4);

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);

    expect(price).toMatchObject({ code: 'not-reached' });
    expect(priceText(price, NOW_MS)).toContain('ask again');
    expect(market.calls().price).toBe(0);
  });

  it('when its lines could not be read costs no search', async () => {
    const { market, desk, signal } = priceDesk();
    market.itemFilters.next(refusal('other'));

    const price = await priceOne({ kind: 'item', item: ring() }, desk, signal);

    expect(price).toMatchObject({ code: 'refused', text: 'archive unreachable' });
    expect(market.calls().price).toBe(0);
  });
});

describe('the lines of an item', () => {
  it('are asked by their kind: a mark of PoB before its section, and a list the site does not know is named', async () => {
    const { market, desk, signal } = priceDesk();
    const line = (text: string, section: string, marks: readonly LineMark[] = []) => ({
      text,
      section,
      understood: true,
      marks,
    });
    market.itemFilters.next({ ok: true, game: 'poe2', stats: [], unmapped: [] });

    const price = await priceOne(
      {
        kind: 'item',
        item: itemOf([], {
          lines: [line('a', 'rune'), line('b', 'explicit', ['desecrated']), line('c', 'buff')],
        }),
      },
      desk,
      signal,
    );

    expect(market.itemFilters.asked()[0]?.mods).toEqual({ rune: [['a']], desecrated: [['b']] });
    expect(market.itemCopy.asked()[0]?.leaveOut).toEqual(['c']);
    expect(price.kind === 'priced' && price.notSearched?.map((l) => [l.line, l.reason])).toEqual([
      ['c', 'not-searched'],
      ['a', 'not-searched'],
      ['b', 'not-searched'],
    ]);
  });

  it('that a total counts stay in the copy and are not named, one no filter reads stays and is', async () => {
    const { market, desk, signal } = priceDesk();
    const IMPLICIT = '+25% to Cold Resistance';
    const LIGHTNING = '+30% to Lightning Resistance';
    const IDLE = 'Grants a Wish';
    const ringOf = itemOf([], {
      lines: [
        { text: IMPLICIT, section: 'implicit', understood: true },
        { text: LIGHTNING, section: 'explicit', understood: true },
        { text: IDLE, section: 'explicit', understood: true },
        { text: '', section: 'explicit', understood: true },
      ],
    });
    // The door as the corpus ring shows it: a total names the lines it knows by name, and counts the implicit one too.
    market.itemFilters.standing(({ mods }) => {
      const total = (mods.implicit === undefined ? 0 : 25) + (mods.explicit?.length === 0 ? 0 : 30);
      const id = 'pseudo.pseudo_total_elemental_resistance';
      const kept = [mods.implicit, mods.explicit].flatMap((of) => of?.flat() ?? []);
      return {
        ok: true,
        game: 'poe2',
        stats: [
          {
            lines: [LIGHTNING],
            filters: [{ id, value: { min: total } }],
            roll: total,
            kind: 'explicit',
            tag: 'pseudo',
          },
        ],
        unmapped: [
          { line: IMPLICIT, kind: 'implicit', reason: 'not-searched' } as const,
          { line: IDLE, kind: 'explicit', reason: 'not-searched' } as const,
        ].filter(({ line }) => kept.includes(line)),
      };
    });

    const price = await priceOne({ kind: 'item', item: ringOf }, desk, signal);

    expect(market.itemCopy.asked()[0]?.leaveOut).toEqual([]);
    expect(price.kind === 'priced' && price.notSearched).toEqual([
      { line: IDLE, kind: 'explicit', reason: 'not-searched' },
    ]);
  });

  it('of a corrupted item are asked for as such: the price check then sends its constant rolls too', async () => {
    const { market, desk, signal } = priceDesk();
    const asking = async (states: readonly 'corrupted'[]) =>
      priceOne({ kind: 'item', item: itemOf([LIFE], { states }) }, desk, signal);

    await asking(['corrupted']);
    await asking([]);

    expect(market.itemFilters.asked().map(({ corrupted }) => corrupted)).toEqual([true, undefined]);
  });

  it('with no filter and in no total cost no search', async () => {
    const { market, desk, signal } = priceDesk();
    market.itemFilters.standing(() => ({
      ok: true,
      game: 'poe2',
      stats: [],
      unmapped: [{ line: GHOST, kind: 'explicit', reason: 'not-searched' }],
    }));

    const price = await priceOne({ kind: 'item', item: itemOf([GHOST]) }, desk, signal);

    expect(price).toMatchObject({
      code: 'nothing-to-search',
      text: `no line of it can be searched: "${GHOST}"`,
    });
    expect(market.calls().price).toBe(0);
  });

  it('that read the same leave the copy together, and both are named', async () => {
    const { market, desk, signal } = priceDesk();
    const twice = itemOf([], {
      lines: [
        { text: LIFE, section: 'implicit', understood: true },
        { text: LIFE, section: 'explicit', understood: true },
        { text: GHOST, section: 'explicit', understood: true },
      ],
    });
    const filters = [{ id: 'explicit.stat_1', value: { min: 1 } }];
    market.itemFilters.next({
      ok: true,
      game: 'poe2',
      stats: [
        { lines: [LIFE], filters, kind: 'explicit' },
        { lines: [GHOST], filters, kind: 'explicit' },
      ],
      unmapped: [{ line: LIFE, kind: 'implicit' }],
    });

    const price = await priceOne({ kind: 'item', item: twice }, desk, signal);

    expect(market.itemCopy.asked()[0]?.leaveOut).toEqual([LIFE]);
    expect(price.kind === 'priced' && price.notSearched?.map((l) => [l.line, l.kind])).toEqual([
      [LIFE, 'implicit'],
      [LIFE, 'explicit'],
    ]);
  });
});
