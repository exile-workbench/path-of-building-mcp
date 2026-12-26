// @layer unit. S40 R11a: which items of its parent a changed build goes on naming as lost.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, Change, Lost } from '../engine/protocol.ts';
import { lostAfter, lostIn } from './lost-since.ts';

const BOW = { slot: 'Weapon 1', name: 'Bogus Bow', why: 'unread' } as const;
const JEWEL = { slot: 'Jewel 123', name: 'Bogus Jewel', why: 'unread' } as const;
const RING = { slot: 'Ring 1', name: 'Bogus Ring', why: 'not worn' } as const;

const factsWith = (
  items: Lost['items'],
  over: Partial<BuildFacts> = {},
  elsewhere: Lost['elsewhere'] = [],
): BuildFacts => ({
  ...corpusState('p2-made-two-sets').facts,
  lost: { gems: [], items, elsewhere, mainSkill: null },
  ...over,
});
const onSet = (items: number): Partial<BuildFacts> => {
  const { sets } = corpusState('p2-made-two-sets').facts;
  return { sets: { ...sets, items: { ...sets.items, active: items } } };
};

const loaded = buildOf('poe2', { id: 'baaaaaaaaaaaa' });
const changed = buildOf('poe2', {
  id: 'bbbbbbbbbbbbb',
  lost: lostAfter(loaded, factsWith([BOW, JEWEL]), []),
});
const names = (lost: ReturnType<typeof lostAfter>): readonly string[] =>
  lost.map(({ name }) => name);

describe('what a changed build still lacks', () => {
  it('is what its parent lost, each item since the load that lost it', () => {
    const later = lostAfter(changed, factsWith([RING]), []);
    expect(later.map(({ name, since }) => [name, since])).toEqual([
      ['Bogus Bow', 'baaaaaaaaaaaa'],
      ['Bogus Jewel', 'baaaaaaaaaaaa'],
      ['Bogus Ring', 'bbbbbbbbbbbbb'],
    ]);
  });

  it('ends for an item whose slot the change names, and where another item is worn now', () => {
    // A flask is the one kind with a slot in this build of the module: an emptied or filled slot names its slot the same way.
    const named: Change = { kind: 'flask', slot: 'Weapon 1', on: 'off' };
    expect(names(lostAfter(changed, factsWith([]), [named]))).toEqual(['Bogus Jewel']);
    expect(names(lostAfter(loaded, factsWith([BOW, JEWEL]), [named]))).toEqual(['Bogus Jewel']);
    const worn = factsWith([], { items: [itemWithLines('Weapon 1', [])] });
    expect(names(lostAfter(changed, worn, []))).toEqual(['Bogus Jewel']);
  });

  it('is kept under another item set and told only under its own', () => {
    const other = lostAfter(changed, factsWith([], onSet(2)), []);
    expect(names(other)).toEqual(['Bogus Bow', 'Bogus Jewel']);
    expect(names(lostIn({ lost: other }, factsWith([], onSet(2))))).toEqual(['Bogus Jewel']);
    expect(names(lostIn({ lost: other }, factsWith([])))).toEqual(['Bogus Bow', 'Bogus Jewel']);
  });

  it('holds the items of the sets that were not active at the load, told once one of them is', () => {
    const helmet = { slot: 'Helmet', name: 'Bogus Helmet', set: 2 } as const;
    const named: Change = { kind: 'flask', slot: 'Helmet', on: 'off' };
    const lost = lostAfter(loaded, factsWith([], {}, [helmet]), [named]);
    expect(lost).toEqual([{ ...helmet, why: 'unread', since: 'baaaaaaaaaaaa' }]);
    expect(lostIn({ lost }, factsWith([]))).toEqual([]);
    expect(names(lostIn({ lost }, factsWith([], onSet(2))))).toEqual(['Bogus Helmet']);
  });

  it('is nothing known for a record without the field', () => {
    expect(lostIn({}, factsWith([BOW]))).toEqual([]);
  });
});
