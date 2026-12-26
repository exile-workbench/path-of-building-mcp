// @layer unit. The run of `outfit` over the fake market and an engine that knows what each item is worth: the sets, the order, what is left out and what a cut run answers.
import { describe, expect, it } from 'vitest';
import { madeSearch, refusal } from '../market.testkit.ts';
import { searchedFor, worn } from '../upgrades.testkit.ts';
import {
  idsIn,
  nowIn,
  outfit,
  SHOP,
  siteOf,
  textOf,
  valueIn,
  type Shop,
} from './outfit.testkit.ts';

describe('outfit', () => {
  const LIFE = nowIn('Life');

  it('answers sets within the budget, each measured with all its items at once', async () => {
    const { answer, world } = await outfit();
    const value = valueIn(answer);

    expect(idsIn(value)).toEqual([
      ...['best: strong, quick, fine', 'cheaper: strong', 'other: strong, quick'],
    ]);
    const [best] = value.sets;
    expect(best?.price).toBeCloseTo(2.9);
    expect(best?.row.score).toBeCloseTo(1.5 * 1.2 * 1.1 - 1);
    expect(world.engine.asked()).toContain('strong & quick & fine');
    expect(best?.items.map(({ handle }) => handle?.ok)).toEqual([true, true, true]);
    expect(value.order?.steps.map(({ items }) => items.length)).toEqual([1, 1, 1]);
    const text = textOf(value);
    expect(text).toMatch(
      /^The best set measured for at most 3 divine: 3 items for 2\.9 divine, \+98%/u,
    );
    expect(text).toContain('a better set is possible');
    // An answer over its size loses its end, so the order stands before the other sets.
    expect(text.indexOf('The order to buy set 1 in')).toBeLessThan(text.indexOf('Set 2, '));
    expect(text).toMatch(/Spent on the trade site: \d+ searches/u);
  });

  it('fills the other slots when every item of one breaks what has no size', async () => {
    const breaks = 'Immunity to Freeze';
    const gloves: Shop[string] = Object.fromEntries(
      Array.from({ length: 4 }, (_, i) => [
        `glove${String(i)}`,
        { ...{ divine: 0.05 + 0.02 * i, gain: 0.15 + 0.02 * i }, breaks },
      ]),
    );
    const kinds = { Boots: 'armour.boots', Belt: 'accessory.belt', Helmet: 'armour.helmet' };
    const more = { Amulet: 'accessory.amulet', 'Body Armour': 'armour.chest' };
    const others = Object.entries({ ...kinds, ...more }).map(([slot, kind]) => ({ slot, kind }));
    const made: Shop = Object.fromEntries(
      others.map(({ slot, kind }) => {
        const id = slot.replaceAll(' ', '');
        const items = {
          [`${id}0`]: { divine: 0.1, gain: 0.05 },
          [id]: { divine: 0.4, gain: 0.08 },
        };
        return [kind, items];
      }),
    );
    const { answer } = await outfit({
      shop: { 'armour.gloves': gloves, ...made },
      ask: { slots: ['Gloves', ...others.map(({ slot }) => slot)] },
    });

    expect(idsIn(valueIn(answer))[0]).toBe('best: Boots, Belt, Helmet, Amulet, BodyArmour');
  });

  it('goes on when a set comes back without numbers, and says how many did', async () => {
    const value = valueIn((await outfit({ late: (items) => items === 3 })).answer);

    expect(idsIn(value)[0]).toBe('best: strong, quick');
    expect(value.order?.steps.map(({ items }) => items.length)).toEqual([1, 1]);
    // Two gloves by two boots, each with the belt.
    expect(textOf(value)).toContain(
      '4 sets got no numbers from Path of Building and are left out, the first one because over 60 s',
    );
  });

  it('says that the best sets wait for the other states, and not that there is none', async () => {
    const down = { kind: 'config', option: 'bannerPlanted', value: false } as const;
    const lines: string[] = [];
    await outfit({
      ask: { alsoIn: [{ name: 'bannerPlanted = false', changes: [down] }] },
      onReport: (soFar) => {
        lines.push(textOf(soFar).split('\n')[0] ?? '');
      },
    });

    expect(new Set(lines)).toContain(
      'No set for at most 3 divine yet: the best ones are not measured in the other states yet',
    );
    expect(lines.filter((line) => line.includes('none is better'))).toEqual([]);
  });

  it('says that the needs of the wearer are not kept when it is for later', async () => {
    const [now, later] = await Promise.all([outfit(), outfit({ ask: { later: true } })]);

    expect(textOf(valueIn(now.answer))).toContain('Every set keeps: what its wearer needs to wear');
    expect(textOf(valueIn(later.answer))).toContain('Every set keeps: Spirit and the other costs');
    expect(textOf(valueIn(later.answer))).toContain(
      'What its wearer needs to wear it is not kept: `later` lets in what cannot be worn yet',
    );
  });

  it('says how old a listing is, and what a search by single gains can miss', async () => {
    const text = textOf(valueIn((await outfit()).answer));

    const gloves = text.split('\n').find((line) => line.includes('- Gloves: '));
    expect(gloves).toMatch(/; (?:when it was )?listed /u);
    expect(text).toContain('items that gain nothing alone and much together can be missed');
    expect(text).toContain('one that gives back an immunity another one takes');
  });

  it('keeps a floor by another item, and buys that one first', async () => {
    const hold = [{ stat: 'Life', least: LIFE }];
    const value = valueIn((await outfit({ ask: { hold, slots: ['Gloves', 'Boots'] } })).answer);

    expect(idsIn(value)[0]).toBe('best: strong, lively');
    const steps = value.order?.steps.map(({ items }) => items.map(({ listing }) => listing.id));
    expect(steps).toEqual([['lively'], ['strong']]);
    expect(textOf(value)).toContain(`Life at least ${LIFE.toLocaleString('en-US')}`);
  });

  it('answers only sets that hold in the other state too, measured there, and says what they have', async () => {
    // The boots give back what the gloves take. With the option off the build has 150 life less, and the strong gloves cost another 100 there that no guess knows of.
    const gloves = { ...SHOP['armour.gloves'], strong: { divine: 1.5, gain: 0.5 } };
    const down = { kind: 'config', option: 'bannerPlanted', value: false } as const;
    const { answer, world } = await outfit({
      ask: {
        hold: [{ stat: 'Life', least: LIFE - 100 }],
        alsoIn: [{ name: 'bannerPlanted = false', changes: [down] }],
      },
      shop: { ...SHOP, 'armour.gloves': gloves },
      down: (ids) => (ids.includes('strong') ? -250 : -150),
    });
    const value = valueIn(answer);

    expect(idsIn(value)[0]).toBe('best: strong, lively, fine');
    expect(world.engine.asked()).toEqual(
      expect.arrayContaining(['config & strong & quick & fine', 'config & strong & lively & fine']),
    );
    expect(value.sets.map(({ states }) => states.map(({ broken }) => broken))).toEqual(
      value.sets.map(() => [[]]),
    );
    const life = (LIFE - 150).toLocaleString('en-US');
    expect(textOf(value)).toContain(`Life ${life} (${life} without the set)`);
    expect(textOf(value)).toContain('- bannerPlanted = false: Fire resistance ');
  });

  it('measures a better set in the other state though a guess speaks against it', async () => {
    // The strong gloves cost 100 life as the build is given and nothing with the option off: the guess takes the 100 there too.
    const down = { kind: 'config', option: 'bannerPlanted', value: false } as const;
    const { answer } = await outfit({
      ask: {
        hold: [{ stat: 'Life', least: LIFE - 100 }],
        alsoIn: [{ name: 'bannerPlanted = false', changes: [down] }],
      },
      down: (ids) => (ids.includes('strong') ? -50 : -150),
    });

    expect(idsIn(valueIn(answer))[0]).toBe('best: strong, quick, fine');
  });

  it('says what is left out when the state without the banner was switched off', async () => {
    const counted = valueIn((await outfit({ banner: true })).answer);
    expect(textOf(counted)).toContain('This build counts a planted banner (bannerPlanted)');
    expect(textOf(counted)).toContain('the sets were not measured without it');
    expect(textOf(valueIn((await outfit()).answer))).not.toContain('planted banner');
  });

  it('puts one listing into one of the two rings', async () => {
    const rings = {
      'accessory.ring': { one: { divine: 1, gain: 0.3 }, two: { divine: 1, gain: 0.1 } },
    };
    const { answer, world } = await outfit({
      ...{ shop: rings, items: [worn('Ring 1'), worn('Ring 2')] },
      ask: { slots: ['Ring 1', 'Ring 2'] },
    });

    const [best] = valueIn(answer).sets;
    expect(best?.items.map(({ listing }) => listing.id).toSorted()).toEqual(['one', 'two']);
    expect(world.engine.asked()).not.toContain('one & one');
  });

  it('names a slot whose search failed, one that found nothing and one it cannot search', async () => {
    const { answer } = await outfit({
      shop: { 'armour.gloves': SHOP['armour.gloves'] },
      ask: { slots: ['Gloves', 'Boots', 'Belt', 'Hat'] },
      before: ({ market }) => {
        const site = siteOf(SHOP);
        market.search.standing((ask) => {
          const kind = searchedFor(ask);
          if (kind === 'armour.boots') {
            return refusal('other');
          }
          return kind === 'accessory.belt' ? siteOf({})(ask) : site(ask);
        });
      },
    });
    const text = textOf(valueIn(answer));

    expect(text).toContain('Not searched: Boots: archive unreachable');
    expect(text).toMatch(/Not searched: Hat: /u);
    expect(text).toContain('Nothing to buy was found, so the worn item stays: Belt');
    expect(text).toContain('A slot that was not searched keeps its worn item');
  });

  it('names the found items that stand in no set, with the reason', async () => {
    const listings = [{ id: 'dear', amount: 3, currency: 'mirror', divine: null }];
    const { answer } = await outfit({
      before: ({ market }) => {
        market.search.standing(() =>
          madeSearch({ game: 'poe2', queryId: 'q', total: 1, listings }),
        );
      },
    });

    expect(textOf(valueIn(answer))).toContain('In no set, the price cannot be compared: 3 items');
  });

  it('answers the best measured so far when it is cut short, and says so', async () => {
    const { answer } = await outfit({
      onReport: ({ setsMeasured }, { run }) => {
        if (setsMeasured > 0) {
          run.abort(new Error('cancelled by the caller'));
        }
      },
    });
    const value = valueIn(answer);

    expect(value.found.ended).toBe('cancelled by the caller');
    expect(value.sets.length).toBeGreaterThan(0);
    expect(value.order).toBeNull();
    expect(textOf(value)).toContain('Cut short, cancelled by the caller: ');
  });

  it('asks for cheap items and for those that lose a resistance, and uniques at the end', async () => {
    const { world } = await outfit({ ask: { slots: ['Gloves', 'Boots'] } });
    const caps = world.market.search.asked().map((ask) => {
      const max = /"price":\{"max":([\d.]+)\}/u.exec(JSON.stringify(ask.query))?.[1];
      return `${searchedFor(ask)} ${String(Number(max))}`;
    });
    const share = Number(caps[2]?.split(' ')[1]);

    expect(caps.slice(0, 6)).toEqual([
      ...[`armour.gloves ${String(share / 4)}`, `armour.boots ${String(share / 4)}`],
      ...[`armour.gloves ${String(share)}`, `armour.boots ${String(share)}`],
      ...[`armour.gloves ${String(share / 16)}`, `armour.boots ${String(share / 16)}`],
    ]);
  });

  it('searches a whole build without being told the slots, and says what the searches did not reach', async () => {
    const { answer, world } = await outfit({ ask: { slots: null } });
    const value = valueIn(answer);

    expect(value.counts.map(({ slot }) => slot)).toEqual([
      ...['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Belt', 'Ring 1'],
    ]);
    expect(world.market.calls().search).toBeLessThanOrEqual(36);
  });

  it('searches the weapons of the set in use, the second one too, and names the idle ones', async () => {
    const idle = ['Weapon 1', 'Weapon 2'].map((slot) => worn(slot, { use: 'other-weapon-set' }));
    const inUse = ['Weapon 1 Swap', 'Weapon 2 Swap'].map((slot) =>
      worn(slot, slot.startsWith('Weapon 1') ? { type: 'Sceptre' } : { type: 'Shield' }),
    );
    const value = valueIn(
      (await outfit({ items: [...idle, ...inUse], ask: { slots: null } })).answer,
    );

    expect(value.counts.map(({ slot }) => slot).slice(0, 3)).toEqual([
      ...['Weapon 1 Swap', 'Weapon 2 Swap', 'Helmet'],
    ]);
    expect(textOf(value)).toContain(
      'Not searched: Weapon 1, Weapon 2: it is on the weapon set that is not in use',
    );
  });

  it('takes the Squire’s own slots into a build that lives by him, and scores by both', async () => {
    const items = [...['Gloves', 'Squire Gloves'].map((slot) => worn(slot))];
    const { answer } = await outfit({ items, ask: { slots: null } });
    const value = valueIn(answer);

    expect(value.counts.map(({ slot }) => slot)).toContain('Squire Gloves');
    expect(textOf(value)).toContain(
      'Not searched: Squire Weapon 1, Squire Weapon 2, Squire Helmet, Squire Body Armour, Squire Boots: it is empty',
    );
    expect(value.found.bySquire).toBe('his-and-own');
    expect(value.found.ruler.stats.map(({ stat }) => stat)).toEqual(
      expect.arrayContaining(['TotalEHP', 'Squire.CombinedDPS', 'Squire.TotalEHP']),
    );
  });

  it('says what stands against the best one when no set holds', async () => {
    const hold = [{ stat: 'Life', least: LIFE + 1000 }];
    const value = valueIn((await outfit({ ask: { hold } })).answer);

    expect(value.sets).toEqual([]);
    expect(textOf(value)).toMatch(
      /^No set for at most 3 divine: of the 5 items alone and the \d+ sets/u,
    );
    expect(textOf(value)).toMatch(
      /The best by the score alone, score \+98% for 2\.9 divine, breaks something: Life is /u,
    );
  });

  it('refuses a floor of an unknown stat, and slots of which none can be searched', async () => {
    const [stat, slot] = await Promise.all([
      outfit({ ask: { hold: [{ stat: 'Lief', least: 1 }] } }),
      outfit({ ask: { slots: ['Hat'] } }),
    ]);

    expect(stat.answer).toMatchObject({ ok: false, error: { code: 'bad-arguments' } });
    expect(stat.world.market.calls().search).toBe(0);
    expect(slot.answer).toMatchObject({ ok: false, error: { code: 'slot-not-searchable' } });
  });
});
