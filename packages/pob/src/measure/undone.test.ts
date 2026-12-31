// @layer unit. Which changes take a state of the build back.
import { describe, expect, it } from 'vitest';
import type { Change } from '../engine/protocol.ts';
import { undoneBy } from './undone.ts';

const banner = ({ up }: { readonly up: boolean }): Change => ({
  kind: 'config',
  option: 'bannerPlanted',
  value: up,
});
const choice = (over: object): Change => ({ kind: 'skill-choices', group: 9, skill: 1, ...over });
const allOn = (...sets: readonly [1] | readonly [2]): Change => ({
  ...{ kind: 'weapon-sets', group: 'all', sets },
});
const helmet = (text: string): Change => ({ kind: 'item', slot: 'Helmet', text, carry: [] });
const level20 = {
  ...{ kind: 'gem', act: 'set', group: 9, place: 2, gem: 'a' },
  ...{ level: 20, quality: 0, on: 'on' },
} as const satisfies Change;

describe('a change on top of a state', () => {
  it.each<[string, readonly [Change, Change], string]>([
    ['its option', [banner({ up: false }), banner({ up: true })], 'the option bannerPlanted'],
    ['its item', [helmet('a'), { kind: 'empty', slot: 'Helmet' }], 'the item in Helmet'],
    ['its group', [choice({ on: 'off' }), choice({ on: 'on' })], 'whether the skill group 9 is on'],
    [
      'its gem',
      [choice({ gem: { place: 2, gem: 'a', on: 'off' } }), level20],
      'the gem 2 of the skill group 9',
    ],
    ['every group', [allOn(1), allOn(2)], 'the weapon sets of the skill group all'],
    [
      'its group with all the others',
      [{ kind: 'weapon-sets', group: 9, sets: [1] }, allOn(2)],
      'the weapon sets of a skill',
    ],
    [
      'its set',
      [
        { kind: 'sets', config: 2 },
        { kind: 'sets', config: 1 },
      ],
      'the config set',
    ],
    [
      'the set it is made in',
      [banner({ up: false }), { kind: 'sets', config: 2 }],
      'what is in the config set',
    ],
    [
      'the tree it is made in',
      [
        { kind: 'passive', act: 'remove', passive: 1 },
        { kind: 'tree', xml: '<a/>', tree: 1 },
      ],
      'what is in the tree set',
    ],
  ])('takes back %s', (_, [state, change], what) => {
    expect(undoneBy([state], [change])).toBe(what);
  });

  it.each<[string, Change, Change]>([
    ['sets the same', banner({ up: false }), banner({ up: false })],
    ['sets another thing', choice({ on: 'off' }), choice({ part: 'Melee' })],
    ['puts on another item than the one that grants its skill', choice({ on: 'off' }), helmet('b')],
    ['moves one skill of all', allOn(1), { kind: 'weapon-sets', group: 9, sets: [2] }],
    ['switches another set', banner({ up: false }), { kind: 'sets', items: 2 }],
  ])('leaves it when it %s', (_, state, change) => {
    expect(undoneBy([state], [change])).toBeNull();
  });
});
