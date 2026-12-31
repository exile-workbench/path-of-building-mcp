// @layer unit. The place a gem has in a state of the build that took out, put in or replaced others.
import { describe, expect, it } from 'vitest';
import type { Change } from '../engine/protocol.ts';
import { gemsPlacedIn } from './gem-places.ts';

const NEW = { level: 1, quality: 0, on: 'on' } as const;
const removed = (place: number): Change => ({
  ...{ kind: 'gem', act: 'remove', group: 1, place, gem: 'x' },
});
const replaced = (place: number): Change => ({
  ...{ kind: 'gem', act: 'replace', group: 1, place, gem: 'x', with: 'y', ...NEW },
});
const added = (): Change => ({ kind: 'gem', act: 'add', group: 1, gem: 'z', ...NEW });
const switched = (place: number): Change => ({
  ...{ kind: 'skill-choices', group: 1, skill: 1, gem: { place, gem: 'x', on: 'off' } },
});

/** The changes in a group of four gems whose second one the state takes out. */
const inState = (...changes: readonly Change[]) =>
  gemsPlacedIn({ counts: new Map([[1, 4]]), state: [removed(2)] }, changes);

describe('a gem behind one the state takes out', () => {
  it('is changed at the place it has there', () => {
    expect(inState(replaced(4))).toEqual([replaced(3)]);
    expect(inState(switched(3))).toEqual([switched(2)]);
    expect(inState(removed(1))).toEqual([removed(1)]);
  });

  it('is found after the changes before it, a gem they put in too', () => {
    expect(inState(removed(3), replaced(3))).toEqual([removed(2), replaced(2)]);
    expect(inState(added(), removed(5))).toEqual([added(), removed(4)]);
  });

  it('is not there when it is the one that went', () => {
    expect(inState(replaced(2))).toBeNull();
  });
});
