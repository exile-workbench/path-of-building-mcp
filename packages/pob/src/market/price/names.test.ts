// @layer unit. S42 R32, AC41: the names PoB cleaned find the game's own, in the poe.ninja ask and in the item copy.
import { describe, expect, it } from 'vitest';
import type { ItemName } from '../port.ts';
import { calledBy, cleanedByPob } from './names.ts';
import { priceOne } from './one-item.ts';
import { itemOf, priceDesk } from './price.testkit.ts';

const entry = (name: string, kind: ItemName['kind'], refName = name): ItemName => ({
  name,
  refName,
  kind,
  bases: [],
});

describe('a name PoB wrote without accents', () => {
  it("becomes the game's own, a shared one a guess", async () => {
    const { market, desk, signal } = priceDesk('poe1');
    const mjolner = itemOf(['+1 to Strength'], {
      name: 'Mjolner',
      base: 'Gavel',
      rarity: 'UNIQUE',
    });
    const staff = itemOf(['+1 to Strength'], { base: 'Maelstrom Staff' });

    market.itemFilters.standing(() => ({ ok: true, stats: [], unmapped: [] }));

    await priceOne({ kind: 'item', item: mjolner }, desk, signal);
    await priceOne({ kind: 'item', item: staff }, desk, signal);

    expect(market.ninja.asked()[0]?.items).toMatchObject([{ name: 'Mjölner' }]);
    expect(market.itemCopy.asked()).toMatchObject([
      { name: 'Mjölner', base: 'Gavel' },
      { name: 'Rune Loop', base: 'Maelström Staff' },
    ]);

    const called = calledBy('poe1', [
      entry('Maelström Staff', 'item'),
      entry('Maelstrom Staff', 'item'),
    ]);
    expect(called('Maelstrom Staff', ['item'])).toEqual({
      name: 'Maelström Staff',
      refName: 'Maelström Staff',
      shared: ['Maelström Staff', 'Maelstrom Staff'],
      known: true,
    });
  });

  it('is looked for among the names of its own kind, and stays as it is when the table has none', () => {
    const called = calledBy('poe2', [entry('Headhunter', 'unique'), entry('Headhunter', 'card')]);

    expect(called('Headhunter', ['unique']).shared).toEqual([]);
    expect(called('Headhunter', ['item'])).toEqual({
      name: 'Headhunter',
      refName: 'Headhunter',
      shared: [],
      known: false,
    });
  });

  it("of a base PoB splits by a variant in brackets is the game's one name, and a name the game writes with brackets stays", () => {
    const called = calledBy('poe1', [
      entry('Two-Stone Ring', 'item'),
      entry('Two-Toned Boots', 'item'),
      entry('Two-Toned Boots', 'item'),
      entry('Waystone', 'item'),
      entry('Waystone (Tier 3)', 'item'),
    ]);

    expect(called('Two-Stone Ring (Fire/Cold)', ['item'])).toEqual({
      name: 'Two-Stone Ring',
      refName: 'Two-Stone Ring',
      shared: [],
      known: true,
    });
    expect(called('Two-Toned Boots (Armour/Energy Shield)', ['item']).name).toBe('Two-Toned Boots');
    expect(called('Waystone (Tier 3)', ['item']).name).toBe('Waystone (Tier 3)');
    expect(called('Odd Ring (Fire/Cold)', ['item']).name).toBe('Odd Ring (Fire/Cold)');
    // A player's own words in a unique's name are no variant of it.
    expect(called('Two-Stone Ring (Fire/Cold)', ['unique']).name).toBe(
      'Two-Stone Ring (Fire/Cold)',
    );
  });

  it('is found by the name of the price table too', () => {
    const called = calledBy('poe2', [entry('The Road Warrior', 'unique', 'The Immortan')]);

    expect(called('The Road Warrior', ['unique']).refName).toBe('The Immortan');
    expect(called('The Immortan', ['unique']).name).toBe('The Road Warrior');
  });
});

describe("PoB's cleaning", () => {
  it('is the one of each pin: PoE2 keeps í and ó as letters, PoE1 makes two marks of each', () => {
    const text = 'Maelström – Ärger <b>ní ó';

    expect(cleanedByPob('poe2', text)).toBe('Maelstrom - ??rger ni o');
    expect(cleanedByPob('poe1', text)).toBe('Maelstrom - ??rger n?? ??');
  });
});
