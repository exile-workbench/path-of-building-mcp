// @layer unit. S40 R13: what a worn line does in the game and no number of PoB holds stands in the basis, for a worn item in use alone.
import { expect, it } from 'vitest';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import { buildOf, corpusState } from './answers.testkit.ts';
import { basisOf, basisRows } from './basis.ts';
import { notCountedOf } from './not-counted.ts';

const BOAR = itemWithLines('Body Armour', ['+50 to Spirit', 'Possessed by Spirit Of The Boar']);
const BOAR_ROW =
  '"Possessed by Spirit Of The Boar" (Body Armour): the exploding boars. Counted are its 20% of damage as extra physical, 50% increased magnitude of bleeding and 8% reduced damage taken';

it('names the exploding boars and the overkill damage by the slot that has the line', () => {
  const boots = itemWithLines('Boots', [
    'Deal 30% of Overkill damage to enemies within 2 metres of the enemy killed',
  ]);
  expect(notCountedOf([BOAR, boots])).toEqual([
    BOAR_ROW,
    '"Deal 30% of Overkill damage to enemies within 2 metres of the enemy killed" (Boots): overkill damage goes to the enemies beside a killed one: it helps to clear and adds nothing against one enemy',
  ]);
});

it('says nothing of an item that is not in use, nor of a possession that ends', () => {
  const charm = itemWithLines('Charm 1', ['Possessed by Spirit Of The Boar for 20 seconds on use']);
  expect(notCountedOf([{ ...BOAR, use: 'other-weapon-set' }, charm])).toEqual([]);
});

it('stands in the basis of an answer', () => {
  const { game, facts, versions } = corpusState('p2-made-two-sets');
  const basis = basisOf(buildOf(game), { ...facts, items: [BOAR] }, versions);
  expect(basisRows(basis)).toContain(`Not counted: ${BOAR_ROW}`);
});
