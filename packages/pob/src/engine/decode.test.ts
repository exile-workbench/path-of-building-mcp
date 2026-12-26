// @layer unit. What encode.lua wrote is read as it is, and broken bytes are refused, never guessed.
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { decode, decodeAnswer } from './decode.ts';
import { answered } from './encoded.testkit.ts';
import type { Change } from './protocol.ts';

const bytes = (text: string): Buffer => Buffer.from(text);

describe('decode', () => {
  it('keeps infinity, minus infinity, not-a-number, booleans and nothing as themselves', () => {
    expect(decode(bytes('[8:ninf;n-inf;nnan;n-0;n0.10000000000000001;TFZ'))).toEqual([
      Infinity,
      -Infinity,
      NaN,
      -0,
      0.1,
      true,
      false,
      null,
    ]);
  });

  it('reads a record as an object and a map as a Map, an absent name stays absent', () => {
    expect(decode(bytes('{2:s4:listM1:s4:Lifen1234.5;s4:none[0:'))).toEqual({
      list: new Map([['Life', 1234.5]]),
      none: [],
    });
  });

  it('counts the bytes of a text, not its letters, and keeps marks inside it', () => {
    const text = 'Відьма ö ;:[2:n1;';
    const size = String(Buffer.byteLength(text));

    expect(decode(bytes(`[2:s${size}:${text}T`))).toEqual([text, true]);
  });

  it('reads a text over 20 MB', () => {
    const text = 'x'.repeat(21 * 1024 * 1024);

    expect(decode(bytes(`s${String(text.length)}:${text}`))).toHaveLength(text.length);
  });

  it('refuses a text of PoB that is no UTF-8, and reads a printed line cut inside a letter', () => {
    const cut = Buffer.from('ö').subarray(0, 1);

    expect(() => decode(Buffer.concat([bytes('s1:'), cut]))).toThrow(TypeError);
    expect(decode(Buffer.concat([bytes('r1:'), cut]))).toBe('�');
  });

  it.each([
    ['nothing at all', '', 'broken at byte 1'],
    ['an unknown mark', 'x', 'broken at byte 1'],
    ['a text that ends early', 's5:abc', 'broken at byte 3'],
    ['a number without its end', 'n12', 'broken at byte 1'],
    ['a number that is none', 'nabc;', 'no number but "abc"'],
    ['an empty number', 'n;', 'no number but ""'],
    ['a list that ends early', '[2:T', 'broken at byte 5'],
    ['a name that is no text', '{1:n1;T', 'broken at byte 6'],
    ['bytes after the value', 'TT', 'broken at byte 1'],
  ])('refuses %s', (_, text, message) => {
    expect(() => decode(bytes(text))).toThrow(message);
  });
});

describe('decodeAnswer', () => {
  it('reads a probe answer and a failure', () => {
    const probed = '{2:s2:okTs5:value{2:s4:baseM1:s4:Lifeninf;s4:rows[1:{2:s7:messages2:nos2:okF';
    const failed = '{4:s4:codes3:bugs7:messages4:downs2:okFs7:printed[1:r5:a lot';

    expect(decodeAnswer('probe', bytes(probed))).toEqual({
      ok: true,
      value: { base: new Map([['Life', Infinity]]), rows: [{ ok: false, message: 'no' }] },
    });
    expect(decodeAnswer('probe', bytes(failed))).toEqual({
      ok: false,
      code: 'bug',
      message: 'down',
      printed: ['a lot'],
    });
  });

  it('refuses an output that holds no value of PoB', () => {
    const answer = '{2:s2:okTs5:value{2:s4:baseM1:s4:LifeZs4:rows[0:';

    expect(() => decodeAnswer('probe', bytes(answer))).toThrow('a value of PoB');
  });

  it('reads the rows of a list in their order, the changes whole, a refused one with what to name', () => {
    const changes = [
      { kind: 'item', slot: 'Ring 1', text: 'Rarity: RARE', carry: ['implicits'] },
      { kind: 'empty', slot: 'Belt' },
      { kind: 'anoint', slot: 'Amulet', line: 1, notable: 'none' },
      { kind: 'rune', slot: 'Helmet', socket: 2, rune: 'None' },
      {
        kind: 'passive',
        act: 'add',
        path: [{ id: 1 }, { id: 2, as: { choice: 'a' } }],
        weaponSet: 2,
      },
      { kind: 'passive', act: 'remove', passive: 1 },
      { kind: 'gem', act: 'add', group: 1, gem: 'a', level: 20, quality: 0, on: 'on' },
      { kind: 'gem', act: 'remove', group: 1, place: 2, gem: 'a' },
      {
        kind: 'gem',
        act: 'replace',
        group: 1,
        place: 2,
        gem: 'a',
        with: 'b',
        level: 1,
        quality: 0,
        on: 'off',
      },
      { kind: 'gem', act: 'set', group: 1, place: 2, gem: 'a', level: 1, quality: 0, on: 'on' },
      { kind: 'sets', tree: 1 },
      { kind: 'tree', xml: '<PathOfBuilding2/>', tree: 2 },
      { kind: 'weapon-sets', group: 1, sets: [1, 2] },
      { kind: 'weapon-sets', group: 'all', sets: [2] },
      { kind: 'skill-choices', group: 1, skill: 2, part: 'Melee', stages: 3 },
      {
        ...{ kind: 'skill-choices', group: 1, skill: 1, on: 'on', secondEffect: 'off' },
        ...{ minion: 'Zombie', gem: { place: 2, gem: 'a', on: 'off' } },
      },
      {
        kind: 'skill-group',
        gems: [{ gem: 'a', level: 20, quality: 0, on: 'on' }],
        weaponSets: [2],
      },
      { kind: 'custom-mods', act: 'set', title: '', text: '+1 to Level', on: 'on' },
      { kind: 'custom-mods', act: 'remove', title: 'Mine' },
    ] as const satisfies readonly Change[];
    const value = {
      rows: [
        { name: 'b', changes, marks: ['lineage'] },
        { name: 'a', refused: { code: 'group-full', message: 'it holds 5', names: ['Pierce'] } },
      ],
      note: null,
    };

    expect(decodeAnswer('list', answered(value))).toEqual({ ok: true, value });
  });

  it('reads a refused try and a refused list as answers, so the engine stays', () => {
    const value = { refused: { code: 'does-not-fit', message: 'a ring is no belt' } };

    expect(decodeAnswer('try', answered(value))).toEqual({ ok: true, value });
    expect(decodeAnswer('list', answered(value))).toEqual({ ok: true, value });
  });

  it.each([
    ['a path that is open', { kind: 'passive', act: 'add', passive: 1, weaponSet: 0 }],
    ['a gem without its state', { kind: 'gem', act: 'add', group: 1, gem: 'a' }],
    [
      'a passive with two picks',
      {
        kind: 'passive',
        act: 'add',
        path: [{ id: 1, as: { choice: 'a', effect: 1 } }],
        weaponSet: 0,
      },
    ],
    ['a field nobody knows', { kind: 'empty', slot: 'Belt', text: '' }],
    ['weapon sets in another order', { kind: 'weapon-sets', group: 1, sets: [2, 1] }],
    ['a new gem without its state', { kind: 'skill-group', gems: [{ gem: 'a', level: 20 }] }],
  ])('refuses a listed change with %s', (_, change) => {
    const rows = [{ name: 'a', changes: [change], marks: [] }];

    expect(() => decodeAnswer('list', answered({ rows, note: null }))).toThrow(ZodError);
  });

  it('refuses a refusal with a code the engine has not', () => {
    const value = { refused: { code: 'busy', message: 'no' } };

    expect(() => decodeAnswer('try', answered(value))).toThrow(ZodError);
  });

  it('reads the names of a tree', () => {
    const value = {
      passives: [{ id: 1, name: 'Heart of Ice', type: 'Notable', ascendancy: null }],
      gems: [{ id: 'Metadata/Items/Gems/A', name: 'Ice Shot' }],
      runes: [],
    };

    expect(decodeAnswer('names', answered(value))).toEqual({ ok: true, value });
  });
});
