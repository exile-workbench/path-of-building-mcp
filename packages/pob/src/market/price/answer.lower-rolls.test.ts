// @layer unit. S42 R33, AC66 (25.12.2026): a price the door says stands on lower rolls is a guess that names the lines, never sure.
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { recordedPrice } from '../market.testkit.ts';
import { itemPriceOf, priceText } from './answer.ts';
import { priceHandle, priceOne } from './one-item.ts';
import { itemOf, NOW_MS, priceDesk, stored } from './price.testkit.ts';

describe('a price that stands on lower rolls', () => {
  const lowerRolls = [
    { text: '+2 to Level of all Comet Skills', min: 1 },
    { text: '+3 to Level of all Spell Skills', min: null },
  ];
  const standsOn =
    'copies with lower rolls: +2 to Level of all Comet Skills from 1, +3 to Level of all Spell Skills at any roll';

  const answered = (game: Game) => ({
    ...recordedPrice(game, game === 'poe2' ? 'ringExalted' : 'itemText'),
    spend: { searches: 0, fetches: 0 },
    lowerRolls,
  });

  it('is a guess that names each line and its roll, for an item, a text and a handle of either game', async () => {
    const { market, desk, signal } = priceDesk();
    const poe1 = priceDesk('poe1');
    market.price.standing(() => answered('poe2'));
    poe1.market.price.standing(() => answered('poe1'));
    const text = { kind: 'text', itemText: 'a copied ring' } as const;

    const prices = [
      await priceOne({ kind: 'item', item: itemOf(['+40 to maximum Life']) }, desk, signal),
      await priceOne(text, desk, signal),
      (await priceHandle(stored(), desk, signal)).others,
      await priceOne(text, poe1.desk, signal),
    ];

    const certainty = { kind: 'guess', match: 'any-roll', matched: standsOn };
    expect(prices.map((p) => p.kind === 'priced' && p.certainty)).toEqual([
      certainty,
      certainty,
      certainty,
      certainty,
    ]);
    const [first = { kind: 'not-priced', code: 'no-market', text: '' } as const] = prices;
    expect(priceText(first, NOW_MS)).toContain(
      `0.05 divine (40 exalted); a guess (any-roll), priced as ${standsOn}; source: trade`,
    );
  });

  it('of a base with a shared name keeps that guess and adds the rolls', () => {
    const certainty = { kind: 'guess', match: 'shared-name', matched: 'A or B' } as const;

    const price = itemPriceOf(
      answered('poe2'),
      { notSearched: [], certainty, warnings: [] },
      { rates: null, nowMs: NOW_MS },
    );

    expect(price).toMatchObject({
      certainty: { kind: 'guess', match: 'shared-name', matched: `A or B; ${standsOn}` },
    });
  });
});
