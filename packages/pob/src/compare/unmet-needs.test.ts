// @layer unit
// S43 R14a: what is worn without the attributes for it, found on 23.12.2026: new boots took the Intelligence the worn body armour asks for, and only a warning far below said so.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import { withSide } from './compare.testkit.ts';
import { unmetNeeds, unmetRows } from './unmet-needs.ts';

const robe = equippedItem({ slot: 'Body Armour', name: 'Blight Ward', base: 'Havoc Raiment' });
const wearing = (
  warned: string | null,
  {
    items = [robe],
    slots = {},
  }: { items?: readonly (typeof robe)[]; slots?: Readonly<Record<string, number>> } = {},
): ReturnType<typeof withSide> =>
  withSide(corpusState('p2-flameblast'), {
    outputs: { Int: 109, ReqInt: 115, ...slots },
    facts: {
      items,
      warnings:
        warned === null ? [] : [`You do not meet the Intelligence requirement of ${warned}`],
    },
  });
const short = (name: string, need: number): unknown => ({
  ...{ name, what: 'Intelligence', need, have: 109 },
});

describe('what cannot be used now', () => {
  it('is said with what is asked for, what is there and how much is short', () => {
    expect(unmetRows(unmetNeeds('poe2', wearing('Blight Ward, Havoc Raiment')))).toEqual([
      'CANNOT BE USED NOW: Blight Ward, Havoc Raiment asks for Intelligence 115, the character has 109, 6 short. The numbers below count it all the same, the game does not: fix this first',
    ]);
  });

  it('is nothing when PoB warns of nothing, whatever a slot asks for', () => {
    const slots = { 'IntRequirementsOnBody Armour': 113 };
    expect(unmetNeeds('poe2', wearing(null, { slots }))).toEqual([]);
  });

  it('holds the worn items behind a bigger need too, by what PoB asks for the slot', () => {
    const slots = { 'IntRequirementsOnBody Armour': 113 };
    expect(unmetNeeds('poe2', wearing('Spark', { slots }))).toEqual([
      short('Spark', 115),
      short('Blight Ward, Havoc Raiment', 113),
    ]);
    // 4 % reduced requirements: the robe asks for 113 on its face and for 108 on the character.
    const eased = { 'IntRequirementsOnBody Armour': 108 };
    expect(unmetNeeds('poe1', wearing('Spark', { slots: eased }))).toEqual([short('Spark', 115)]);
    const items = [{ ...robe, use: 'disabled' } as const];
    expect(unmetNeeds('poe2', wearing('Spark', { slots, items }))).toHaveLength(1);
  });

  it('says a magic item once, though PoB names it in full', () => {
    const slots = { IntRequirementsOnBoots: 115 };
    const items = [equippedItem({ slot: 'Boots', base: 'Two-Toned Boots (Armour/Evasion)' })];
    expect(unmetNeeds('poe2', wearing('Vile Two-Toned Boots of X', { slots, items }))).toEqual([
      short('Vile Two-Toned Boots of X', 115),
    ]);
  });

  it('has words of its own for the supports PoB sums up', () => {
    expect(unmetNeeds('poe2', wearing('your total Intelligence support gems.'))).toEqual([
      short('the sum of the support gems', 115),
    ]);
  });
});
