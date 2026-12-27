// @layer unit. The command `price`: the four ways to name what is priced, and a market that refused.
import { describe, expect, it } from 'vitest';
import { seenListing, stored } from '../market/listings/listings.testkit.ts';
import { refusal } from '../market/market.testkit.ts';
import { marketCommands } from './upgrades.testkit.ts';

describe('price', () => {
  it('prices a text, a handle and a worn item, each by its own words', async () => {
    const t = marketCommands();
    const { market, deps } = t.market;
    const handle = await stored(deps.listings, seenListing());

    expect(await t.text('price', { text: 'an item copy', game: 'poe2' })).toMatch(
      /^The item: [\d.,]+ divine .*source: trade.*lines not searched/u,
    );
    expect(await t.text('price', { item_id: handle })).toMatch(
      new RegExp(`^${handle}, asked by its seller: .*\nwhat others ask for items like it: `, 'u'),
    );
    expect(await t.text('price', { build_id: await t.load(), slot: 'Ring 1' })).toMatch(
      /^Ring 1: Old Ring 1, Ring Base: [\d.,]+ divine /u,
    );
    expect(market.price.asked().map(({ build }) => build)).toEqual([
      null,
      null,
      expect.stringMatching(/^b[0-9a-f]{12}$/u),
    ]);
  });

  it('takes one of the four ways and asks nobody otherwise', async () => {
    const t = marketCommands();
    const id = await t.load();
    const wrong = [
      {},
      { text: 'an item' },
      { build_id: id },
      { build_id: id, slot: 'Ring 1', all: true },
    ];

    for (const args of wrong) {
      expect(await t.text('price', args)).toMatch(/^bad-arguments: `price` takes exactly one/u);
    }
    expect(await t.text('price', { build_id: id, slot: 'Belt' })).toMatch(
      /^unknown-slot: .* wears nothing in a slot "Belt".*\nhint: the slots with an item: Ring 1$/u,
    );
    expect(t.market.market.calls().price).toBe(0);
  });

  it('of one item starts beside four searches of upgrades, of a whole build waits behind them', async () => {
    const t = marketCommands();
    const id = await t.load();
    t.market.market.search.hold();
    const texts = await Promise.all(
      [1, 2, 3, 4, 5].map(async (top) =>
        t.text('upgrades', { build_id: id, slot: 'Ring 1', top, wait_s: 0 }),
      ),
    );
    expect(texts.map((text) => text.startsWith('WAITS FOR ITS TURN behind 4 runs'))).toEqual([
      ...[false, false, false, false],
      true,
    ]);

    expect(await t.text('price', { text: 'an item copy', game: 'poe2' })).toMatch(/^The item: /u);
    expect(await t.text('price', { build_id: id, all: true, wait_s: 0 })).toMatch(
      /^WAITS FOR ITS TURN behind 5 runs/u,
    );
    await t.pob.stop();
  });

  it('refuses when the market did, with what has to be done', async () => {
    const t = marketCommands();
    t.market.market.price.standing(() => refusal('part-off'));

    expect(await t.text('price', { text: 'an item copy', game: 'poe2' })).toMatch(
      /^market-refused: The item was not priced: .*\nhint: no waiting ends it/u,
    );
  });
});
