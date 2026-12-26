// @layer unit. S41 R5a to R7, AC19: a caller's words become ids, or are refused with the closest three. The names and ids are PoB's own (tree `1_0`, both `Gems.lua`), cut to what is asked here.
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, sets } from '../answers/answers.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, ConfigOption, Names, OpenChange } from '../engine/protocol.ts';
import type { AskedChange } from './change.ts';
import { nameIndexOf } from './names.ts';
import { resolveChanges, type Resolving } from './resolve.ts';

type Passives = Names['passives'];
const passive = (
  id: number,
  name: string,
  more: Partial<Passives[number]> = {},
): Passives[number] => ({
  ...{ id, name, type: 'Notable', ascendancy: null },
  ...more,
});

const GEMS = 'Metadata/Items/Gems/SkillGem';

const pobNames = (over: Partial<Names> = {}): Names => ({
  passives: [
    passive(1155, 'Devastation'),
    passive(48_006, 'Devastation'),
    passive(20_159, 'Marked for Death', { ascendancy: 'Assassin' }),
    passive(36_976, 'Marked for Death'),
    passive(100, "The Mórrigan's Balance"),
    passive(101, "Zealot's Oath", { type: 'Keystone' }),
    passive(102, 'Iron Will', { type: 'Keystone' }),
    passive(103, 'Iron Will'),
    passive(104, 'Shuriken '),
    passive(105, 'Heavy Buffer'),
    passive(106, '', { type: 'Normal' }),
    ...Array.from({ length: 25 }, (_, at) => passive(200 + at, 'Attribute', { type: 'Normal' })),
  ],
  gems: [
    { id: `${GEMS}Fireball`, name: 'Fireball' },
    { id: `${GEMS}Firestorm`, name: 'Firestorm' },
    { id: `${GEMS}Barrage`, name: 'Barrage' },
    { id: `${GEMS}SupportBarrage`, name: 'Barrage Support' },
    { id: `${GEMS}Unleash`, name: 'Unleash' },
    { id: `${GEMS}UnleashSupport`, name: 'Unleash' },
    { id: `${GEMS}WarlordsMark`, name: "Warlord's Mark" },
    { id: `${GEMS}SummonChaosGolemAltY`, name: 'Summon Chaos Golem of the Maelström' },
  ],
  runes: ['Body Rune', 'Greater Body Rune', 'Lesser Body Rune', 'Iron Rune', 'Desert Rune'].map(
    (name) => ({ id: name, name }),
  ),
  ...over,
});

const OPTIONS: readonly ConfigOption[] = [
  {
    name: 'usePowerCharges',
    label: 'Do you use Power Charges?',
    section: 'Combat',
    type: 'check',
    choices: [],
    defaultValue: null,
    defaultPlaceholder: null,
  },
] as const;

const buildFacts = (over: Partial<BuildFacts> = {}): BuildFacts => ({
  ...corpusState('p2-made-two-sets').facts,
  items: [equippedItem({ slot: 'Ring 1' }), equippedItem({ slot: 'Amulet' })],
  flasks: [
    { slot: 'Flask 1', kind: 'flask', name: 'a flask', on: false },
    { slot: 'Charm 2', kind: 'charm', name: 'a charm', on: true },
  ],
  skillGroups: [
    { ...group([gem('Spark')]), position: 1 },
    { ...group([gem("Warlord's Mark"), gem('Fireball')]), position: 4 },
  ],
  sets: {
    trees: sets(1, 'Early', 'Late'),
    items: sets(1, 'Early', 'Late'),
    skills: sets(1, 'Early', 'Late'),
    config: sets(1, 'Default'),
  },
  ...over,
});

const HELD = 'i0123456789ab';

const resolving = (over: Partial<Resolving> = {}): Resolving => ({
  game: 'poe2',
  facts: buildFacts(),
  names: nameIndexOf(pobNames()),
  options: OPTIONS,
  items: {
    put: async (text) =>
      Promise.resolve(
        text === 'refused'
          ? { ok: false, error: { code: 'bad-arguments', message: 'The item text is empty.' } }
          : { ok: true, value: HELD },
      ),
    find: async (id) =>
      Promise.resolve(
        id === HELD
          ? { ok: true, value: 'the held text' }
          : { ok: false, error: { code: 'unknown-item', message: `No item "${id}" is known.` } },
      ),
  },
  switched: async () => Promise.reject(new Error('nothing asked for the build after a switch')),
  other: async () => Promise.reject(new Error('nothing asked for another build')),
  ...over,
});

const resolved = async (
  changes: readonly AskedChange[],
  over: Partial<Resolving> = {},
): Promise<readonly OpenChange[] | string> => {
  const answer = await resolveChanges(changes, resolving(over));
  return answer.ok
    ? answer.value
    : `${answer.error.code}: ${answer.error.message} | ${answer.error.hint ?? 'no hint'}`;
};
const one = async (
  change: AskedChange,
  over: Partial<Resolving> = {},
): Promise<OpenChange | string | undefined> => {
  const answer = await resolved([change], over);
  return typeof answer === 'string' ? answer : answer[0];
};

const add = (word: string | number): AskedChange => ({ kind: 'passive', add: word });
const anoint = (notable: string | number | null): AskedChange => ({ kind: 'anoint', notable });
const gemAdd = (name: string): AskedChange => ({ kind: 'gem', skill: 'Spark', add: name });
const rune = (name: string | null): AskedChange => ({
  kind: 'rune',
  slot: 'ring 1',
  socket: 1,
  rune: name,
});

describe('a name', () => {
  it.each([
    { typed: 'HEAVY buffer', id: 105, why: 'in another case' },
    { typed: "The Morrigan's Balance", id: 100, why: 'without its accent' },
    { typed: 'The Mórrigan’s Balance', id: 100, why: 'with a typographic apostrophe' },
    { typed: 'The Mórrigan´s Balance', id: 100, why: 'with its accent apart' },
    { typed: ' Heavy  Buffer ', id: 105, why: 'with a double space' },
    { typed: 'shuriken', id: 104, why: "without the blank PoB's own data ends it with" },
    { typed: '48006', id: 48_006, why: 'that is an id in a text' },
    { typed: 48_006, id: 48_006, why: 'that is an id' },
  ])('is the same $why', async ({ typed, id }) => {
    expect(await one(add(typed))).toEqual({
      ...{ kind: 'passive', act: 'add', passive: id, weaponSet: 0 },
    });
  });

  it('that PoB does not know is refused with the closest three, a part of one too', async () => {
    expect(await one(add('Heavy Bufer'))).toMatch(
      /^unknown-passive: The passive tree of this build has no passive "Heavy Bufer"\. \| the closest ones: "Heavy Buffer", "[^"]+", "[^"]+"$/u,
    );
    expect(await one(add('Heavy'))).toContain('the closest ones: "Heavy Buffer", ');
    expect(await one(add(48_007))).toBe(
      'unknown-passive: The passive tree of this build has no passive with the id 48007. | the closest ids: 48006 "Devastation", 100 "The Mórrigan\'s Balance", 200 "Attribute"',
    );
    expect(await one(add('  '))).toContain('unknown-passive');
  });

  it('that two things share is refused with the id of each', async () => {
    expect(await one(add('devastation'))).toBe(
      'name-shared: 2 passives are called "Devastation". | name one by its id: 1155 (Notable), 48006 (Notable)',
    );
    expect(await one(add('Iron Will'))).toBe(
      'name-shared: 2 passives are called "Iron Will". | name one by its id: 102 (Keystone), 103 (Notable)',
    );
    expect(await one({ kind: 'passive', remove: 'Marked for Death' })).toBe(
      'name-shared: 2 passives are called "Marked for Death". | name one by its id: 20159 (Notable, Assassin); 36976 (Notable)',
    );
    expect(await one(gemAdd('unleash'))).toBe(
      `name-shared: 2 gems are called "Unleash". | name one by its id: ${GEMS}Unleash, ${GEMS}UnleashSupport`,
    );
  });

  it('that many things share names twenty of them, how many are left and how to get them', async () => {
    const text = await one(add('Attribute'));
    expect(text).toContain('name-shared: 25 passives are called "Attribute".');
    expect(text).toContain(
      '219 (Normal) and 5 more. `rank` with the list `passives` and `small` true names',
    );
  });
});

describe('an anoint', () => {
  const place = { kind: 'anoint', slot: 'Amulet', line: 1 } as const;

  it('looks among the notables of the main tree only', async () => {
    expect(await one(anoint('Iron Will'))).toEqual({ ...place, notable: 103 });
    expect(await one(anoint('Marked for Death'))).toEqual({ ...place, notable: 36_976 });
    expect(await one(anoint(null))).toEqual({ ...place, notable: 'none' });
    expect(await one({ ...place, notable: 103, slot: 'ring 1', line: 2 })).toEqual({
      ...{ kind: 'anoint', notable: 103, slot: 'Ring 1', line: 2 },
    });
  });

  it('refuses what is no such notable, and a name two of them share', async () => {
    expect(await one(anoint("Zealot's Oath"))).toMatch(
      /^does-not-fit: "Zealot's Oath" is no notable of the main tree but 101 \(Keystone\), so no item can be anointed with it\. \| the closest ones: "[^"]+", "[^"]+", "[^"]+"$/u,
    );
    expect(await one(anoint(20_159))).toContain('but 20159 (Notable, Assassin), so no item');
    expect(await one(anoint('Devastation'))).toContain('name-shared: 2 notables');
    expect(await one(anoint('Heavy Bufer'))).toContain('has no notable "Heavy Bufer"');
  });
});

describe('a passive', () => {
  it('keeps what the caller said of it', async () => {
    expect(
      await resolved([
        { kind: 'passive', add: 105, attribute: 'int', weaponSet: 2, choice: 'Cold' },
        { kind: 'passive', add: 105, effect: 'some effect' },
        { kind: 'passive', add: 105, tattoo: 'some tattoo' },
        { kind: 'passive', remove: 'Heavy Buffer' },
      ]),
    ).toEqual([
      {
        ...{ kind: 'passive', act: 'add', passive: 105, attribute: 'int', weaponSet: 2 },
        pick: { choice: 'Cold' },
      },
      { kind: 'passive', act: 'add', passive: 105, weaponSet: 0, pick: { effect: 'some effect' } },
      { kind: 'passive', act: 'add', passive: 105, weaponSet: 0, pick: { tattoo: 'some tattoo' } },
      { kind: 'passive', act: 'remove', passive: 105 },
    ]);
  });
});

describe('a gem', () => {
  const added = { kind: 'gem', act: 'add', group: 1 } as const;

  it('is told from its support variant by the whole name', async () => {
    expect(await one(gemAdd('barrage'))).toEqual({ ...added, gem: `${GEMS}Barrage` });
    expect(await one(gemAdd('Barrage support'))).toEqual({
      ...added,
      gem: `${GEMS}SupportBarrage`,
    });
  });

  it('with a level behind its name is refused with the gem and where a level goes', async () => {
    expect(await one(gemAdd('Fireball 20'))).toBe(
      'unknown-gem: Path of Building has no gem "Fireball 20". | the closest ones: "Fireball", "Firestorm", "Barrage". The name stands alone: a level goes in `level`, a quality in `quality`',
    );
  });

  it('is taken by its id in its own case only', async () => {
    expect(await one(gemAdd(`${GEMS}UnleashSupport`))).toEqual({
      ...added,
      gem: `${GEMS}UnleashSupport`,
    });
    expect(await one(gemAdd(`${GEMS}unleashsupport`))).toContain('unknown-gem');
  });

  it('becomes each act with the state the caller gave, in the group of the skill', async () => {
    const skill = 'warlord’s  mark';
    const inGroup = { kind: 'gem', group: 4 } as const;
    expect(
      await resolved([
        { kind: 'gem', skill, add: 'Fireball', level: 20, quality: 0, on: false },
        { kind: 'gem', skill, remove: 'Fireball' },
        { kind: 'gem', skill, replace: 'Fireball', with: 'Firestorm', on: true },
        { kind: 'gem', skill: '#4.2', set: 'Fireball', level: 1 },
      ]),
    ).toEqual([
      { ...inGroup, act: 'add', gem: `${GEMS}Fireball`, level: 20, quality: 0, on: 'off' },
      { ...inGroup, act: 'remove', gem: `${GEMS}Fireball` },
      {
        ...{ ...inGroup, act: 'replace', gem: `${GEMS}Fireball` },
        ...{ with: `${GEMS}Firestorm`, on: 'on' },
      },
      { ...inGroup, act: 'set', gem: `${GEMS}Fireball`, level: 1 },
    ]);
  });

  it('of an unknown skill, or a replacement that is none, is refused', async () => {
    expect(await one({ kind: 'gem', skill: 'Sparks', add: 'Fireball' })).toContain(
      'unknown-skill: This build has no active skill "Sparks"',
    );
    const asked = { kind: 'gem', skill: 'Spark', replace: 'Fireball', with: 'Firestrom' } as const;
    expect(await one(asked)).toContain('has no gem "Firestrom". | the closest ones: "Firestorm"');
  });
});

describe('a rune', () => {
  const place = { kind: 'rune', slot: 'Ring 1', socket: 1 } as const;

  it('is taken by its whole name, and null empties the socket', async () => {
    expect(await one(rune('body rune'))).toEqual({ ...place, rune: 'Body Rune' });
    expect(await one(rune(null))).toEqual({ ...place, rune: 'None' });
  });

  it('by a short name is refused with the closest three', async () => {
    expect(await one(rune('Body'))).toBe(
      'unknown-rune: Path of Building has no rune "Body". | the closest ones: "Body Rune", "Lesser Body Rune", "Greater Body Rune". null empties the socket',
    );
  });

  it('does not fit a build of poe1', async () => {
    const names = nameIndexOf(pobNames({ runes: [] }));
    for (const name of ['Body Rune', null]) {
      expect(await one(rune(name), { game: 'poe1', names })).toBe(
        'does-not-fit: This build is of poe1, which has no runes. | no hint',
      );
    }
  });
});

describe('an item', () => {
  it('goes to the engine as its text, by its id too, with what is carried', async () => {
    expect(
      await resolved([
        { kind: 'item', slot: 'RING 1', text: 'a ring', carry: ['anoint'] },
        { kind: 'item', slot: ' Ring 2 ', id: HELD },
        { kind: 'empty', slot: 'amulet' },
      ]),
    ).toEqual([
      { kind: 'item', slot: 'Ring 1', text: 'a ring', carry: ['anoint'] },
      { kind: 'item', slot: 'Ring 2', text: 'the held text', carry: [] },
      { kind: 'empty', slot: 'Amulet' },
    ]);
  });

  it('is refused as the store refuses it', async () => {
    expect(await one({ kind: 'item', slot: 'Ring 1', text: 'refused' })).toContain('bad-arguments');
    expect(await one({ kind: 'item', slot: 'Ring 1', id: 'i1' })).toBe(
      'unknown-item: No item "i1" is known. | no hint',
    );
  });
});

describe('a flask', () => {
  it('is found by its slot, where the list put one before it too', async () => {
    expect(await one({ kind: 'flask', slot: 'charm 2', on: false })).toEqual({
      ...{ kind: 'flask', slot: 'Charm 2', on: 'off' },
    });
    const changes = [
      { kind: 'item', slot: 'Flask 2', text: 'a flask' },
      { kind: 'flask', slot: 'Flask 2', on: true },
    ] as const;
    expect(await resolved(changes)).toMatchObject([{}, { slot: 'Flask 2', on: 'on' }]);
  });

  it('in a slot that holds none is refused with the ones that do', async () => {
    expect(await one({ kind: 'flask', slot: 'Flask 3', on: true })).toBe(
      'unknown-slot: No flask, charm or tincture stands in a slot "Flask 3" of this build. | the closest slots that hold one: "Flask 1", "Charm 2"',
    );
    const facts = buildFacts({ flasks: [] });
    expect(await one({ kind: 'flask', slot: 'Flask 3', on: true }, { facts })).toContain(
      'the active item set holds none',
    );
  });
});

describe('a config option', () => {
  it('is checked against the options of PoB', async () => {
    const change = { kind: 'config', option: 'usePowerCharges', value: true } as const;
    expect(await one(change)).toEqual(change);
    expect(await one({ ...change, option: 'usePowerCharge' })).toContain('unknown-option');
  });
});

describe('a list of changes', () => {
  it('with one unknown name is refused whole', async () => {
    expect(await resolved([add(105), add('Heavy Bufer')])).toContain('unknown-passive');
  });

  it('names only the sets the caller named', async () => {
    expect(await one({ kind: 'sets', items: 'late' })).toEqual({ kind: 'sets', items: 2 });
    expect(await one({ kind: 'sets', tree: 'Never' })).toContain('unknown-stage');
    expect(await one({ kind: 'stage', title: 'Never' })).toContain('unknown-stage');
  });

  it('reads what stands after a switch of sets in the build after it, once', async () => {
    const asked: (readonly OpenChange[])[] = [];
    const late = {
      facts: buildFacts({ skillGroups: [{ ...group([gem('Barrage')]), position: 2 }] }),
      names: nameIndexOf(pobNames({ passives: [passive(7, 'Heavy Buffer')] })),
    };
    const switched: Resolving['switched'] = async (changes) => {
      asked.push(changes);
      return Promise.resolve({ ok: true, value: late });
    };
    const stage = { kind: 'stage', tree: 2, items: 2, skills: 2, config: 1 } as const;
    expect(
      await resolved(
        [
          add('Heavy Buffer'),
          { kind: 'stage', title: 'Late' },
          { kind: 'config', option: 'usePowerCharges', value: true },
          add('Heavy Buffer'),
          { kind: 'main-skill', skill: 'Barrage' },
        ],
        { switched },
      ),
    ).toEqual([
      { kind: 'passive', act: 'add', passive: 105, weaponSet: 0 },
      stage,
      { kind: 'config', option: 'usePowerCharges', value: true },
      { kind: 'passive', act: 'add', passive: 7, weaponSet: 0 },
      { kind: 'main-skill', group: 2, skill: 1 },
    ]);
    expect(asked).toEqual([[{ kind: 'passive', act: 'add', passive: 105, weaponSet: 0 }, stage]]);
    const byId: readonly AskedChange[] = [
      { kind: 'stage', title: 'Late' },
      { kind: 'main-skill', skill: '#2.1' },
    ];
    expect(await resolved(byId, { switched })).toContain(
      'unknown-skill: The skill id #2.1 is of the build before the sets were switched.',
    );
  });

  it('holds the kinds that carry a state, a skill of them in the build after a switch', async () => {
    const facts = buildFacts({ skillGroups: [{ ...group([gem('Barrage')]), position: 2 }] });
    const value = { facts, names: nameIndexOf(pobNames()) };
    const switched: Resolving['switched'] = async () => Promise.resolve({ ok: true, value });
    const changes: readonly AskedChange[] = [
      { kind: 'stage', title: 'Late' },
      { kind: 'weapon-sets', skill: 'Barrage', sets: [1] },
    ];
    expect(await resolved(changes, { switched })).toEqual([
      { kind: 'stage', tree: 2, items: 2, skills: 2, config: 1 },
      { kind: 'weapon-sets', group: 2, sets: [1] },
    ]);
  });

  it('is refused when the build after the switch cannot be read', async () => {
    const error = { code: 'engine-died', message: 'PoB died.' } as const;
    const switched: Resolving['switched'] = async () => Promise.resolve({ ok: false, error });
    const changes: readonly AskedChange[] = [{ kind: 'sets', tree: 'Late' }, add(105)];
    expect(await resolved(changes, { switched })).toBe('engine-died: PoB died. | no hint');
  });
});
