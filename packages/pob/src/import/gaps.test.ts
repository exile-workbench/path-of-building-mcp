// @layer unit
// What an import left out and what it cannot carry over facts made as the engine answers them.
import { AgentCharacterAnswerSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, mainSkill } from '../answers/answers.testkit.ts';
import { equippedItem, itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, EquippedItem, Passive } from '../engine/protocol.ts';
import { recorded, refusalText } from '../doors/doors.testkit.ts';
import { gapsOf, importText } from './gaps.ts';
import type { Came, Gap } from './gaps.ts';
import { prepareCharacter } from './prepare.ts';
import type { Prepared } from './prepare.ts';
import { statesOf } from './states.ts';

const ready = (given: Parameters<typeof prepareCharacter>[0]): Prepared => {
  const result = prepareCharacter(given);
  if (!result.ok) {
    throw new Error(refusalText(result));
  }
  return result.value;
};

const poe2 = (over: object = {}, passives: object = {}): Prepared =>
  ready(
    JSON.stringify({
      name: 'Character1',
      realm: 'poe2',
      class: 'Ranger',
      league: 'Standard',
      level: 12,
      equipment: [],
      skills: [],
      jewels: [],
      passives: {
        hashes: [],
        specialisations: {},
        skill_overrides: {},
        quest_stats: [],
        jewel_data: {},
        ...passives,
      },
      ...over,
    }),
  );

const recordedPoe1 = (): Prepared =>
  ready(recorded('agent-character.json', 'response', AgentCharacterAnswerSchema));

const passive = (id: number): Passive => ({
  ...{ id, name: 'A passive', type: 'Normal' },
  ...{ ascendancy: null, isQuestReward: false, choice: null, weaponSet: null, lines: [] },
});

const came = (over: Partial<BuildFacts> = {}, rest: Partial<Omit<Came, 'facts'>> = {}): Came => ({
  facts: { ...corpusState('p2-made-two-sets').facts, ...over },
  placed: [],
  unknownGems: [],
  unusable: [],
  ...rest,
});

const texts = (gaps: readonly Gap[]): readonly string[] =>
  gaps.map(({ kind, what, reason }) => `${kind} ${what}: ${reason}`);

describe('what an import left out', () => {
  it('names each item and jewel of the JSON that stands in no slot, with its reason', () => {
    const jewel = { id: 'in-gloves', typeLine: 'Sapphire', baseType: 'Sapphire', name: 'Vivid' };
    const prepared = poe2({
      equipment: [
        { id: 'belt', inventoryId: 'Belt', typeLine: 'Wide Belt' },
        { id: 'tail', inventoryId: 'Tail', typeLine: 'Tail Ring' },
        { id: 'helm', inventoryId: 'Helm', name: 'Crown', typeLine: 'Unheard Cap' },
        { id: 'third', inventoryId: 'Weapon3', typeLine: 'Crude Bow' },
        { inventoryId: 'Ring', typeLine: 'Iron Ring' },
        { inventoryId: 'Chakra', baseType: 'Desert Rune', x: 2 },
        { id: 'gloves', inventoryId: 'Gloves', typeLine: 'Linen Wraps', socketedItems: [jewel] },
      ],
      jewels: [{ id: 'tree', inventoryId: 'PassiveJewels', typeLine: 'Ruby' }],
    });
    const facts = { spareItems: [spare('third')] };
    const placed = [
      { id: 'belt', slot: 'Belt' },
      { id: 'gloves', slot: 'Gloves' },
      { id: 'tree', slot: 'Jewel 1' },
    ];
    const noBase = 'Path of Building made no item of it: it does not know its base or its rarity';
    expect(texts(gapsOf(prepared, came(facts, { placed })))).toEqual([
      'item Tail Ring: Path of Building has no slot for its place "Tail"',
      `item Crown, Unheard Cap: ${noBase}`,
      'item Crude Bow: the build holds it, in no slot',
      'item Iron Ring: the JSON gives it no id: whether PoB took it was not checked',
      'item Desert Rune: it is a rune on the character itself: whether PoB took it was not checked',
      `jewel Vivid, Sapphire: ${noBase}`,
    ]);
  });

  it('names the first of two things with one id: PoB keeps the last', () => {
    const ring = { id: 'same', typeLine: 'Iron Ring' };
    const prepared = poe2({
      equipment: [
        { ...ring, inventoryId: 'Ring', name: 'First' },
        { ...ring, inventoryId: 'Ring2', name: 'Second' },
      ],
    });
    const placed = [
      { id: 'same', slot: 'Ring 1' },
      { id: 'same', slot: 'Ring 2' },
    ];
    expect(texts(gapsOf(prepared, came({}, { placed })))).toEqual([
      'item First, Iron Ring: another item of the JSON has the same id, and PoB keeps the last one alone',
    ]);
  });

  it('names a rune that is not on its item, one for one, and a line PoB does not understand', () => {
    const rune = { baseType: 'Iron Rune' };
    const belt = { id: 'belt', inventoryId: 'Belt', typeLine: 'Wide Belt' };
    const prepared = poe2({
      equipment: [
        {
          ...belt,
          // The last is the gem of the skill the belt gives.
          socketedItems: [
            rune,
            rune,
            { baseType: 'Body Rune' },
            { baseType: 'Geyser', support: false },
          ],
        },
      ],
    });
    const worn = itemWithLines('Belt', ['Returns to you'], {
      sockets: [{ rune: 'Iron Rune' }, { rune: 'Body Rune' }, { rune: null }],
    });
    const other = itemWithLines('Helmet', ['A line of another item']);
    const placed = [{ id: 'belt', slot: 'Belt' }];
    expect(texts(gapsOf(prepared, came({ items: [other, worn] }, { placed })))).toEqual([
      'rune Iron Rune: it is not on the item in the build under this name: Wide Belt',
      'line "Returns to you" of Wide Belt: Path of Building does not understand the line, it counts for nothing',
    ]);
  });

  it('names a line of two worn copies once, with both slots', () => {
    const sword = { name: 'Greentusk', typeLine: 'Sanctuary Sword' };
    const equipment = ['Weapon', 'Offhand'].map((id) => ({ ...sword, id, inventoryId: id }));
    const items = ['Weapon 1', 'Weapon 2'].map((slot) => itemWithLines(slot, ['Returns to you']));
    const placed = items.map(({ slot }, at) => ({ id: equipment[at]?.id ?? '', slot }));
    expect(texts(gapsOf(poe2({ equipment }), came({ items }, { placed })))).toEqual([
      'line "Returns to you" of Greentusk, Sanctuary Sword in Weapon 1 and Weapon 2: Path of Building does not understand the line, it counts for nothing',
    ]);
  });

  it('names a skill PoB does not know with its supports, and one that is off, unusable or unpaid', () => {
    const prepared = poe2({
      skills: [{ typeLine: 'New Skill', socketedItems: [{ typeLine: 'Martial Tempo' }] }],
    });
    const support = { ...gem('Feeding Frenzy'), support: true };
    const facts = {
      skillGroups: [
        group([gem('Ice Shot')]),
        { ...group([gem('Barrage')]), enabled: false },
        { ...group([gem('Rake')]), weaponSets: [] },
        { ...group([gem('Frost Wall')]), skills: [] },
        { ...group([support]), skills: [] },
      ],
      warnings: [
        'You do not have enough Mana to use: Ice Shot, Barrage',
        'Your unreserved Spirit is negative',
      ],
    };
    const unusable = [{ group: 1, skill: 'Ice Shot', reason: 'No usable weapon equipped' }];
    expect(texts(gapsOf(prepared, came(facts, { unknownGems: ['New Skill'], unusable })))).toEqual([
      'skill New Skill: Path of Building does not know this gem, it is not in the build, and its supports went with it: Martial Tempo',
      'skill Barrage: its group is off',
      'skill Rake: it can run in no weapon set',
      'skill Frost Wall: Path of Building makes no usable skill of it',
      'skill Feeding Frenzy: its group holds supports alone, no skill',
      'skill Ice Shot: Path of Building counts it for nothing: No usable weapon equipped',
      'skill Ice Shot: it cannot be paid for: not enough unreserved mana to pay for it',
      'skill Barrage: it cannot be paid for: not enough unreserved mana to pay for it',
      'skill one or more that reserve Spirit: the unreserved Spirit is negative, so not all of them can be on at once. Path of Building does not say which',
    ]);
  });

  it('counts the passives against the hashes and both weapon sets', () => {
    const prepared = poe2({}, { hashes: [4, 5], specialisations: { set1: [7, 6], set2: [8] } });
    const passives = {
      ...{ allocated: [passive(4), passive(8)], asked: [], unknown: [6] },
      questRewards: null,
    };
    expect(texts(gapsOf(prepared, came({ passives })))).toEqual([
      "passive 1 passives, by id: 6: this PoB's tree does not hold them",
      'passive 2 passives, by id: 5, 7: PoB did not allocate them, and does not say why',
    ]);
  });

  it('names the passives of cluster jewels PoB lost, and counts those the JSON does not name', () => {
    const named = (nodes: object): object => ({ subgraph: { nodes } });
    const prepared = ready(
      JSON.stringify({
        ...{ name: 'Character1', realm: 'pc', class: 'Witch', league: 'Standard', level: 90 },
        ...{ equipment: [], jewels: [] },
        passives: {
          ...{
            hashes: [4],
            hashes_ex: [2, 5, 8, 11, 90],
            mastery_effects: {},
            skill_overrides: {},
          },
          jewel_data: {
            '3': { type: 'JewelStr' },
            '20': named({
              '2': { name: 'Feast' },
              '5': { name: 'Damage' },
              '8': { name: 'Damage' },
            }),
            '21': named({ '11': { name: 'Small Jewel Socket' } }),
          },
        },
      }),
    );
    const socket = (id: number, name: string): Passive => ({
      ...passive(id),
      name,
      type: 'Socket',
    });
    const allocated = [
      // A socket of the tree itself stands for none of a cluster jewel.
      socket(4, 'Small Jewel Socket'),
      { ...passive(65_552), name: 'Damage' },
    ];
    const told = (more: readonly Passive[]): readonly string[] =>
      texts(
        gapsOf(
          prepared,
          came({
            passives: {
              allocated: [...allocated, ...more],
              asked: [],
              unknown: [],
              questRewards: null,
            },
          }),
        ),
      );
    const silent = 'PoB did not allocate them, and does not say why';
    expect(told([])).toEqual([
      `passive 3 passives of cluster jewels: Feast, Damage, Small Jewel Socket: ${silent}`,
      'passive 1 passives of cluster jewels: PoB did not allocate them, and the JSON does not name them',
    ]);
    expect(told([socket(16_218, 'Small Jewel Socket'), passive(65_553)])).toEqual([
      `passive 2 passives of cluster jewels: Feast, Damage: ${silent}`,
    ]);
  });

  it('is nothing for the recorded PoE1 character when all of it came', () => {
    const prepared = recordedPoe1();
    if (prepared.game !== 'poe1') {
      throw new Error('the recorded character is of PoE1');
    }
    const { equipment, jewels, passives } = prepared.character;
    const placed = [...equipment, ...jewels].map(({ id = '' }, at) => ({
      id,
      slot: `Slot ${String(at)}`,
    }));
    const ids = [...passives.hashes, ...passives.hashes_ex.map((_, at) => 65_536 + at)];
    const all = came(
      { passives: { allocated: ids.map(passive), asked: [], unknown: [], questRewards: null } },
      { placed },
    );
    expect(placed.length).toBeGreaterThan(2);
    expect(gapsOf(prepared, all)).toEqual([]);

    const none = texts(gapsOf(prepared, came()));
    expect(none.filter((row) => /^(?:item|jewel) /u.test(row))).toHaveLength(placed.length);
    expect(none).toContain(
      'skill Enduring Cry: its item is not in the build: Nebulis, Synthesised Void Sceptre',
    );
    expect(none.join('\n')).toContain(
      `passive ${String(passives.hashes_ex.length)} passives of cluster jewels: `,
    );
  });

  it('leaves the bag of PoE1 alone', () => {
    const answer = recorded('agent-character.json', 'response', AgentCharacterAnswerSchema);
    const items = [{ id: 'bag', inventoryId: 'MainInventory', typeLine: 'Iron Ring' }];
    const bag = ready({ ...answer, items: { items }, passives: { hashes: [], items: [] } });
    expect(gapsOf(bag, came())).toEqual([]);
  });
});

describe('the text of an import', () => {
  it('says which weapon set the numbers are of where both hold a weapon, with the change to the other', () => {
    const items = ['Weapon 1', 'Weapon 1 Swap'].map((slot) => equippedItem({ slot }));
    const told = (held: readonly EquippedItem[], weaponSet: number): string | undefined =>
      statesOf(poe2(), came({ items: held, mainSkill: mainSkill('Ice Shot', { weaponSet }) })).find(
        (row) => row.startsWith('Weapon set of a skill'),
      );

    expect(told(items, 1)).toContain(
      '. Both sets hold a weapon, and the numbers are of set 1: if he fights with the other one, make a `change`: {"kind":"weapon-sets","skill":"all","sets":[2]}',
    );
    expect(told(items, 2)).toContain('are of set 2');
    expect(told(items, 2)).toContain('"sets":[1]}');
    expect(told(items.slice(0, 1), 1)).not.toContain('numbers are of');
    const shield = equippedItem({ slot: 'Weapon 2 Swap' });
    expect(told([...items.slice(0, 1), shield], 1)).not.toContain('numbers are of');
  });

  it('begins with what was guessed, then the five states, then what is missing', () => {
    const prepared = poe2({}, { quest_stats: undefined });
    const both = { ...group([gem('Ice Shot')]), weaponSets: [1, 2] };
    const facts = came({
      mainSkill: mainSkill('Ice Shot', { part: 'Arrow', stages: 3 }),
      skillGroups: [
        { ...both, skills: [...both.skills, ''] },
        { ...group([gem('Rake')]), weaponSets: [1] },
      ],
      flasks: [{ slot: 'Flask 1', kind: 'flask', name: 'Life Flask', on: false }],
    });
    const rows = importText({
      gaps: gapsOf(prepared, facts),
      states: statesOf(prepared, facts),
      missing: prepared.missing,
    });
    expect(rows).toEqual([
      "The main skill was guessed and the config is Path of Building's default: every number below stands on that, not on how he plays",
      'Not in this import, GGG does not say it:',
      '- Config: the level came with it, the resistance penalty is an estimate by his level and his points, -60%: it is 0 to -60 by the level of the area he is in, not by his own, and other in a hideout, `resistancePenalty` sets it; no quest reward stands among his passives, so none is counted; all else stands at PoB\'s default, the enemy at the preset "Pinnacle" too',
      '- Flasks and charms: all off, they give nothing: Life Flask',
      '- Main skill: PoB took the group with the most gems, Ice Shot',
      '- Weapon set of a skill: which one he chose is not known. These can run in both: Ice Shot',
      '- Part, stage, minion: PoB\'s first of each, for the main skill part "Arrow", 3 stages',
      'Not in the JSON, taken as empty:',
      '- the JSON has no `quest_stats`: how many boss faces he broke is not known',
      'Left out of the build: nothing was found. Each item, jewel and passive of the JSON was looked for in it, and PoB named no gem it does not know',
    ]);
    expect(rows[0]).not.toMatch(/\d/u);
  });

  it('counts the quest rewards among the passives, and names those that came as text alone', () => {
    const prepared = poe2(
      {},
      { quest_stats: ['31 [BrokenFace|Broken Boss Faces]', '+30 to [Spirit]'] },
    );
    const taken = (count: number) =>
      came({
        passives: {
          ...{ allocated: [], asked: [], unknown: [] },
          questRewards: { taken: count, of: 19 },
        },
      });
    expect(statesOf(prepared, taken(9))[0]).toContain(
      '; 9 quest rewards came with his passives; rewards the JSON names as text alone, which PoB does not count: +30 to [Spirit]; ',
    );
    expect(statesOf(poe2(), taken(0))[0]).toContain(
      '; no quest reward stands among his passives, so none is counted; all else',
    );
  });

  it('names a passive whose choice PoB does not know', () => {
    const prepared = poe2(
      {},
      { hashes: [22_820], skill_overrides: { 22820: { name: 'New Relic' } } },
    );
    const passives = {
      // As the engine answers it: the lines of all that is offered, and none of them counts.
      allocated: [
        {
          ...passive(22_820),
          lines: ['+1 Charm Slot'],
          isQuestReward: true,
          choice: 'missing' as const,
        },
        { ...passive(64_768), isQuestReward: true, choice: 57_480 },
      ],
      ...{ asked: [], unknown: [], questRewards: { taken: 1, of: 19 } },
    };
    expect(texts(gapsOf(prepared, came({ passives })))).toEqual([
      'passive 1 passives, by id: 22820: they are taken and give nothing, PoB does not know the choice made there',
    ]);
  });

  it('names what did not come thing by thing', () => {
    const prepared = poe2(
      { equipment: [{ id: 'tail', inventoryId: 'Tail', typeLine: 'Tail Ring' }] },
      { hashes: [5], quest_stats: ['+30 to Spirit'] },
    );
    const facts = came();
    expect(
      importText({ gaps: gapsOf(prepared, facts), states: [], missing: prepared.missing }).slice(1),
    ).toEqual([
      'In the JSON and not working in the build:',
      '- item Tail Ring: Path of Building has no slot for its place "Tail"',
      '- 1 passives, by id: 5: PoB did not allocate them, and does not say why',
    ]);
  });

  it('of PoE1 says that the bandit and the pantheon are not known, unless the JSON holds them', () => {
    const answer = recorded('agent-character.json', 'response', AgentCharacterAnswerSchema);
    const facts = came({
      mainSkill: null,
      skillGroups: [group([gem('Vaal Haste'), gem('Grace')])],
    });
    const site = statesOf(ready(answer), facts);
    expect(site).toHaveLength(5);
    expect(site[0]).toContain(
      'not known, the JSON does not name them, so PoB counts none: bandit, major pantheon, minor pantheon;',
    );
    expect(site.slice(1)).toEqual([
      'Flasks and charms: none is worn that is off',
      'Main skill: none is set, the character has no skill PoB can use',
      'Weapon set of a skill: Path of Exile 1 has none',
      "Part, stage, minion: PoB's first of each; of a Vaal aura the ordinary aura is off, the Vaal gems here: Vaal Haste",
    ]);
    const own = { ...answer.passives, bandit_choice: 'Alira', pantheon_major: 'Soul of Lunaris' };
    expect(statesOf(ready({ ...answer, passives: own }), facts)[0]).toContain(
      'read from the JSON: bandit, major pantheon; not known, the JSON does not name them, so PoB counts none: minor pantheon;',
    );
  });
});

/** An item the build holds in no slot, as PoB writes it. */
const spare = (id: string): BuildFacts['spareItems'][number] => ({
  ...equippedItem({ text: `Rarity: NORMAL\nCrude Bow\nUnique ID: ${id}` }),
  slot: null,
  use: 'not-worn',
  useCause: null,
});
