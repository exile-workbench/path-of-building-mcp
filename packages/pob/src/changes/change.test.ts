// @layer unit. S41 R7, R20: what a caller may write for a change, a candidate and a list, and what a broken one is told.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CandidateSchema, ChangeSchema, ChangesSchema, NamedListSchema } from './change.ts';

/** What the caller reads of a refusal. */
const refusal = (schema: z.ZodType, given: unknown): string => {
  const read = schema.safeParse(given);
  return read.success ? 'taken' : read.error.issues.map(({ message }) => message).join('. ');
};

const SAME = [
  { kind: 'item', slot: 'Ring 1', text: 'Rarity: RARE', carry: ['anoint', 'runes'] },
  { kind: 'item', slot: 'Jewel 7960', id: 'L0123456789' },
  { kind: 'empty', slot: 'Weapon 2' },
  { kind: 'flask', slot: 'Charm 1', on: false },
  { kind: 'anoint', notable: 'Heart of Ice' },
  { kind: 'anoint', notable: null, slot: 'Belt', line: 2 },
  { kind: 'rune', slot: 'Body Armour', socket: 1, rune: null },
  { kind: 'passive', add: 'Heart of Ice', attribute: 'dex' },
  { kind: 'passive', add: 7960, choice: 'Of Cold' },
  { kind: 'passive', add: 7960, effect: 48_385 },
  { kind: 'passive', add: 7960, tattoo: 'Tattoo of the Ramako Scout' },
  { kind: 'passive', remove: 7960 },
  { kind: 'gem', skill: 'Ice Shot', add: 'Scattershot' },
  { kind: 'gem', skill: '#2.1', remove: 'Scattershot' },
  { kind: 'gem', skill: 'Ice Shot', replace: 'Scattershot', with: 'Pierce', level: 20 },
  { kind: 'gem', skill: 'Ice Shot', set: 'Ice Shot', quality: 0, on: false },
  { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
  { kind: 'main-skill', skill: 'Ice Shot' },
  { kind: 'stage', title: 'Endgame' },
  { kind: 'sets', tree: '#2', config: 'Boss' },
  { kind: 'weapon-sets', skill: 'Ice Shot', sets: [1, 2] },
  { kind: 'skill-choices', skill: 'Ice Shot', on: false },
  { kind: 'skill-choices', skill: 'Ice Shot', gem: 'Pierce', on: true },
  { kind: 'skill-choices', skill: 'Ice Shot', part: 'Cone', stages: 3, minion: 'Zombie' },
  {
    kind: 'skill-group',
    gems: [
      { name: 'Haste', level: 20 },
      { name: 'Vitality', on: false },
    ],
  },
  { kind: 'custom-mods', title: '', text: '+1 to Level', on: false },
  { kind: 'custom-mods', title: 'Mine', text: null },
] as const;

describe('a change', () => {
  it.each(SAME)('is read as it was written: %o', (change) => {
    expect(ChangeSchema.parse(change)).toEqual(change);
  });

  it('names the weapon set of its points as the code does', () => {
    expect(ChangeSchema.parse({ kind: 'passive', add: 1, weapon_set: 2 })).toEqual({
      kind: 'passive',
      add: 1,
      weaponSet: 2,
    });
  });

  it.each([
    ['an item with a text and an id', { kind: 'item', slot: 'Belt', text: 'a', id: 'i1' }],
    ['an item with neither', { kind: 'item', slot: 'Belt' }],
    ['a passive to add and to remove', { kind: 'passive', add: 1, remove: 2 }],
    ['a passive with nothing to do', { kind: 'passive', attribute: 'str' }],
    ['a removal with a weapon set', { kind: 'passive', remove: 2, weapon_set: 1 }],
    ['a passive with two picks', { kind: 'passive', add: 1, choice: 'a', tattoo: 'b' }],
    ['a gem to add and to remove', { kind: 'gem', skill: 'a', add: 'b', remove: 'c' }],
    ['a gem replaced by none', { kind: 'gem', skill: 'a', replace: 'b' }],
    ['a gem that comes for none', { kind: 'gem', skill: 'a', add: 'b', with: 'c' }],
    ['a gem set to nothing', { kind: 'gem', skill: 'a', set: 'b' }],
    ['a removed gem with a level', { kind: 'gem', skill: 'a', remove: 'b', level: 3 }],
    ['sets that name none', { kind: 'sets' }],
    ['skill choices that choose nothing', { kind: 'skill-choices', skill: 'a' }],
  ])('is refused with the fields its kind takes: %s', (_, change) => {
    expect(refusal(ChangeSchema, change)).toMatch(
      new RegExp(`^a change of the kind ${change.kind} takes [^.]*\`$|^a change .* alone$`, 'u'),
    );
  });

  it('names the fields of a tree, of a second effect and of a new group as the code does', () => {
    const asked = [
      { kind: 'tree', from_build_id: 'b0123456789ab', stage: 'Endgame' },
      { kind: 'skill-choices', skill: 'Vaal Grace', second_effect: false },
      { kind: 'skill-group', gems: [{ name: 'Haste' }], weapon_sets: [2] },
    ];
    expect(ChangesSchema.parse(asked)).toEqual([
      { kind: 'tree', fromBuildId: 'b0123456789ab', stage: 'Endgame' },
      { kind: 'skill-choices', skill: 'Vaal Grace', secondEffect: false },
      { kind: 'skill-group', gems: [{ name: 'Haste' }], weaponSets: [2] },
    ]);
  });

  it.each([
    ['a gem with nothing to switch', { kind: 'skill-choices', skill: 'a', gem: 'b', part: 'c' }],
    ['a block taken away and on', { kind: 'custom-mods', title: 'a', text: null, on: true }],
    ['weapon sets that are none', { kind: 'weapon-sets', skill: 'a', sets: [] }],
    ['a group with no gem', { kind: 'skill-group', gems: [] }],
  ])('is refused: %s', (_, change) => {
    expect(ChangeSchema.safeParse(change).success).toBe(false);
  });

  it('of an unknown kind is refused with every kind there is', () => {
    expect(refusal(ChangeSchema, { kind: 'craft' })).toBe(
      'the `kind` of a change is missing or wrong, it is one of item, empty, flask, anoint, rune, passive, gem, config, main-skill, stage, sets, tree, weapon-sets, skill-choices, skill-group, custom-mods',
    );
  });

  it('with a field its kind has not is refused by the name of the field', () => {
    expect(refusal(ChangeSchema, { kind: 'empty', slot: 'Belt', text: 'a' })).toContain('"text"');
  });

  it('is shown to a model with every kind, its fields and none of the code names', () => {
    const shown = JSON.stringify(z.toJSONSchema(ChangesSchema, { io: 'input' }));
    expect(shown).toContain('"weapon_set"');
    expect(shown).not.toContain('"weaponSet"');
    for (const { kind } of SAME) {
      expect(shown).toContain(`"const":"${kind}"`);
    }
  });
});

describe('a candidate', () => {
  it('takes 1 to 50 changes, with a name or without', () => {
    const change = { kind: 'empty', slot: 'Belt' };
    const list = (length: number) => Array.from({ length }, () => change);
    expect(CandidateSchema.parse({ changes: list(50) })).toEqual({ changes: list(50) });
    expect(CandidateSchema.safeParse({ name: 'no belt', changes: list(1) }).success).toBe(true);
    expect(CandidateSchema.safeParse({ changes: list(0) }).success).toBe(false);
    expect(CandidateSchema.safeParse({ changes: list(51) }).success).toBe(false);
    expect(CandidateSchema.safeParse({ name: '', changes: list(1) }).success).toBe(false);
  });
});

describe('a list by name', () => {
  it.each([
    { list: 'anoints' },
    { list: 'supports', skill: 'Ice Shot', replace: 'Pierce' },
    { list: 'passives', within: 5, small: true, attribute: 'int' },
    { list: 'runes', slot: 'Helmet', socket: 1 },
    { list: 'items', slot: 'Ring 2' },
    { list: 'uniques', slot: 'Belt' },
  ])('is read as it was written: %o', (asked) => {
    expect(NamedListSchema.parse(asked)).toEqual(asked);
  });

  it('goes 1 to 15 points far', () => {
    const within = (points: number): boolean =>
      NamedListSchema.safeParse({ list: 'passives', within: points }).success;
    expect([0, 1, 15, 16].map(within)).toEqual([false, true, true, false]);
  });

  it('of an unknown name is refused with every list there is', () => {
    expect(refusal(NamedListSchema, { list: 'flasks' })).toBe(
      'the name of a `list` is missing or wrong, it is one of anoints, supports, passives, runes, items, uniques',
    );
  });
});
