// @layer unit. Which build of a line is its earlier state, and which line a build begins.
import { describe, expect, it } from 'vitest';
import type { Change } from '../engine/protocol.ts';
import { earlierOf, setsState, type Joined, type JoinedBy } from './earlier.ts';
import { lineIdOf } from './line-id.ts';

const joined = (
  order: number,
  how: JoinedBy,
  isNamed: Joined['isNamed'] = how !== 'proposal',
): Joined => ({ id: `b${String(order)}`, label: how, how, atMs: 1, order, isNamed });

describe('the earlier state', () => {
  it('is the last build that joined by a file, a change or a carry', () => {
    const chosen = [joined(1, 'file'), joined(2, 'change'), joined(3, 'carry')] as const;
    expect(earlierOf([])).toBeNull();
    expect(chosen.map((_, index) => earlierOf(chosen.slice(0, index + 1))?.id)).toEqual([
      'b1',
      'b2',
      'b3',
    ]);
    for (const how of ['import', 'code', 'link', 'ladder', 'save'] as const) {
      expect(earlierOf([joined(4, how)]), how).toBeNull();
      expect(earlierOf([...chosen, joined(4, how)])?.id, how).toBe('b3');
    }
  });
});

describe('a change', () => {
  const gem = { kind: 'gem', act: 'set', group: 1, place: 1, gem: 'x', level: 20, quality: 0 };
  it.each<readonly [string, Change, 'state' | 'no state']>([
    ['an item', { kind: 'empty', slot: 'Amulet' }, 'no state'],
    ['a passive', { kind: 'passive', act: 'remove', passive: 1 }, 'no state'],
    ['a gem', { ...gem, kind: 'gem', act: 'set', on: 'on' }, 'no state'],
    ['a gem that is off', { ...gem, kind: 'gem', act: 'set', on: 'off' }, 'state'],
    ['the config', { kind: 'config', option: 'enemyLevel', value: 79 }, 'state'],
    ['the weapon sets', { kind: 'weapon-sets', group: 'all', sets: [2] }, 'state'],
    ['a flask', { kind: 'flask', slot: 'Flask 1', on: 'on' }, 'state'],
    ['the sets', { kind: 'sets', tree: 2 }, 'state'],
  ])('of %s chooses its part of the state: %o is %s', (_, change, is) => {
    expect(setsState([change])).toBe(is === 'state');
    expect(setsState([{ kind: 'empty', slot: 'Ring 1' }, change])).toBe(is === 'state');
  });
});

describe('a proposal nobody named', () => {
  it('is not the earlier state', () => {
    const file = joined(1, 'file');
    expect(earlierOf([file, joined(2, 'proposal')])).toBe(file);
    expect(earlierOf([joined(2, 'proposal')])).toBeNull();
    expect(earlierOf([file, { ...joined(2, 'proposal'), isNamed: true }])?.id).toBe('b2');
  });
});

describe('the line a build begins', () => {
  const HASH = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';
  const xmlOf = (hash: string): string =>
    `<PathOfBuilding2><Build level="1"/><Import lastCharacterHash="${hash}"/></PathOfBuilding2>`;
  const start = { game: 'poe2', xml: xmlOf(''), file: null, buildId: 'b1' } as const;

  it('is that of his character in this game, wherever the text came from', () => {
    const line = lineIdOf({ ...start, xml: xmlOf(HASH) });
    expect(line).toMatch(/^l[0-9a-f]{12}$/u);
    const file = { ...start, xml: xmlOf(HASH.toUpperCase()), file: 'D:\\a.xml', buildId: 'b2' };
    expect(lineIdOf(file)).toBe(line);
    expect(lineIdOf({ ...start, xml: xmlOf(HASH), game: 'poe1' })).not.toBe(line);
  });

  it('is that of the file without a character, and else its own', () => {
    const ofFile = lineIdOf({ ...start, file: 'D:\\Мои\\A.xml' });
    expect(lineIdOf({ ...start, file: 'd:\\мои\\a.XML', buildId: 'b2' })).toBe(ofFile);
    expect(lineIdOf({ ...start, xml: xmlOf('not a hash'), file: 'D:\\Мои\\A.xml' })).toBe(ofFile);
    const own = lineIdOf(start);
    const other = lineIdOf({ ...start, buildId: 'b2' });
    expect(new Set([ofFile, own, other]).size).toBe(3);
  });
});
