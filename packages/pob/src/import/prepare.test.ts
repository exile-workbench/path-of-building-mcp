// @layer unit
// GGG's JSON made ready for PoB's import (S43 R1, R4, R5, AC3, AC11). PoE1 stands on the recorded answer. PoE2 stands on made ones, in the shape PoB 2's importer and its tests read (`vendor/pob2/spec/System/TestImportReimport_spec.lua`): no answer of GGG has proven it.
import {
  AgentCharacterAnswerSchema,
  AgentCharacterPoe2AnswerSchema,
} from '@exile-workbench/contracts';
import type {
  AgentCharacterAnswer,
  AgentCharacterPoe2Answer,
  Game,
} from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { corpusState } from '../answers/answers.testkit.ts';
import { recorded, refusalText } from '../doors/doors.testkit.ts';
import { gapsOf } from './gaps.ts';
import { prepareCharacter } from './prepare.ts';
import type { Prepared } from './prepare.ts';

const answered = (): AgentCharacterAnswer =>
  recorded('agent-character.json', 'response', AgentCharacterAnswerSchema);

const gem = (typeLine: string, over: object = {}): object => ({
  support: false,
  typeLine,
  properties: [
    { name: 'Level', values: [['20', 0]] },
    { name: 'Quality', values: [['+0%', 0]] },
  ],
  ...over,
});

/** A made PoE2 character, whole. */
const poe2 = (over: object = {}): object => ({
  name: 'Character1',
  realm: 'poe2',
  class: 'Ranger',
  league: 'Standard',
  level: 12,
  equipment: [],
  skills: [gem('Ice Shot')],
  jewels: [],
  passives: {
    hashes: [1, 2],
    specialisations: { set1: [3], set2: [] },
    skill_overrides: {},
    quest_stats: [],
    jewel_data: {},
  },
  ...over,
});

const ready = (given: unknown, game?: Game): Prepared => {
  const result = prepareCharacter(JSON.stringify(given), game);
  if (!result.ok) {
    throw new Error(refusalText(result));
  }
  return result.value;
};

const refusal = (given: unknown, game?: Game): string =>
  refusalText(prepareCharacter(JSON.stringify(given), game));

describe('a member that is null', () => {
  // GGG's answer of 17.12.2026: a skill an item gives has no place, so its x, y and inventoryId are null.
  it('is one that is not there', () => {
    const granted = { x: null, y: null, inventoryId: null, gemTabs: [{ name: null }] };
    const { character } = ready(poe2({ skills: [gem('Purity of Ice', granted)] }));

    expect(character).toEqual(
      ready(poe2({ skills: [gem('Purity of Ice', { gemTabs: [{}] })] })).character,
    );
  });
});

describe('an answer with a missing list', () => {
  it('is named or refused, and no build is held', () => {
    for (const key of ['equipment', 'skills', 'passives']) {
      for (const absent of [undefined, null]) {
        expect(refusal(poe2({ [key]: absent }))).toMatch(
          new RegExp(`^bad-import: .* it has no ${key}\\. .* No build is held\\.\nhint: `, 'u'),
        );
      }
    }
    const { items, ...half } = answered();
    expect(
      refusalText(prepareCharacter({ ...half, items: { character: items['character'] } })),
    ).toMatch(/^bad-import: .* it has no equipment\./u);

    const bare = ready(poe2({ jewels: undefined, passives: {} }));
    expect(bare.character).toMatchObject({
      jewels: [],
      passives: {
        hashes: [],
        specialisations: {},
        skill_overrides: {},
        quest_stats: [],
        jewel_data: {},
      },
    });
    expect(bare.missing.map((row) => /`(\w+)`/u.exec(row)?.[1])).toEqual([
      'jewels',
      'hashes',
      'specialisations',
      'skill_overrides',
      'quest_stats',
      'jewel_data',
    ]);

    const strange = { id: 'a', inventoryId: 'Tail', name: '', typeLine: 'Tail Ring' };
    expect(
      gapsOf(ready(poe2({ equipment: [strange] })), {
        facts: corpusState('p2-made-two-sets').facts,
        placed: [],
        unknownGems: [],
        unusable: [],
      })[0],
    ).toEqual({
      kind: 'item',
      what: 'Tail Ring',
      reason: 'Path of Building has no slot for its place "Tail"',
    });
  });

  it('is no empty one: a character with nothing on is ready and nothing is named', () => {
    const naked = ready(poe2({ equipment: [], skills: [] }));
    expect(naked.character).toMatchObject({ equipment: [], skills: [] });
    expect(naked.missing).toEqual([]);
  });

  it('names what PoE1 does not give of the tree', () => {
    const { items, passives, ...rest } = answered();
    const { hashes } = passives;
    const result = prepareCharacter({ ...rest, items, passives: { hashes } });
    expect(result.ok && result.value.missing.map((row) => /`(\w+)`/u.exec(row)?.[1])).toEqual([
      'jewels',
      'hashes_ex',
      'mastery_effects',
      'skill_overrides',
      'jewel_data',
    ]);
  });
});

describe('a JSON with no realm', () => {
  it('is refused without a game', () => {
    const nameless = poe2({ realm: undefined });
    expect(refusal(nameless)).toBe(
      'bad-arguments: The JSON does not say which game it is of: it has no realm this module knows. Nothing was loaded.\nhint: `game`: `poe1` or `poe2`',
    );
    expect(refusal(poe2({ realm: 'moon' }))).toMatch(/^bad-arguments: /u);
    expect(ready(nameless, 'poe2').game).toBe('poe2');
  });

  it('a realm of the other game than the call names is refused', () => {
    expect(refusal(poe2(), 'poe1')).toBe(
      'bad-arguments: The character is of Path of Exile 2, the call names Path of Exile 1. Nothing was loaded.\nhint: `game`: `poe2`',
    );
    expect(refusalText(prepareCharacter(answered(), 'poe2'))).toMatch(/^bad-arguments: /u);
    expect(ready(poe2()).game).toBe('poe2');
  });
});

describe('a character of PoE1', () => {
  it("is put together from the site's two halves as PoB does it", () => {
    const answer = answered();
    const result = prepareCharacter(answer, 'poe1');
    expect(result).toMatchObject({
      ok: true,
      value: {
        game: 'poe1',
        // The SHA-1 of "Character2".
        nameHash: 'fdbe63459a8bd649fffb54acfb862d11033062b8',
        missing: [],
        character: {
          class: 'Chieftain',
          level: 100,
          league: 'Allflame',
          equipment: answer.items['items'],
          jewels: answer.passives['items'],
          passives: answer.passives,
        },
      },
    });
    expect(result.ok && JSON.stringify(result.value.character)).not.toContain('Account1');
    expect(result.ok && result.value.character.name).toBe('character');
  });

  it('gets an empty list for a gem with no properties, also on a guardian, and names the gem', () => {
    const bareGem = { typeLine: 'Frostbite', support: false } as const;
    const jewel = { id: 'j', abyssJewel: true, typeLine: 'Murderous Eye Jewel' };
    const belt = { id: 'b', inventoryId: 'Belt', typeLine: 'Stygian Vise' };
    const answer = answered();
    const result = prepareCharacter({
      ...answer,
      items: {
        items: [{ ...belt, socketedItems: [bareGem, gem('Grace'), jewel] }],
        guardian: [{ ...belt, id: 'g', socketedItems: [{ ...bareGem, typeLine: 'Haste' }] }],
      },
    });
    expect(result).toMatchObject({
      value: {
        character: {
          equipment: [{ socketedItems: [{ typeLine: 'Frostbite', properties: [] }, {}, jewel] }],
          guardian: [{ socketedItems: [{ typeLine: 'Haste', properties: [] }] }],
        },
        missing: [
          'the JSON has no `properties` of these gems, so PoB counts them at level 20 and quality 0: Frostbite, Haste',
        ],
      },
    });
  });
});

describe('a character of PoE2', () => {
  const door = (body: object): AgentCharacterPoe2Answer =>
    AgentCharacterPoe2AnswerSchema.parse({
      ok: true,
      game: 'poe2',
      account: 'Account1#0001',
      cached: false,
      ageMinutes: 0,
      fetchedAt: '2026-09-17T08:00:00.000Z',
      character: { name: 'Character1', league: 'Standard', class: 'Ranger', level: 12 },
      items: [],
      passives: {},
      body,
    });

  it('is read out of the answer of GGG, and the engine gets no name', () => {
    const { character } = recorded(
      'agent-character-poe2.json',
      'upstream',
      z.object({ character: z.record(z.string(), z.unknown()) }),
    );
    const result = prepareCharacter(door(character), 'poe2');
    expect(result).toMatchObject({
      ok: true,
      value: {
        game: 'poe2',
        missing: [],
        nameHash: '531c0620441f8797918a9b9c8e78199cb202d9ae',
        character: {
          class: 'Gemling Legionnaire',
          level: 92,
          equipment: [{ typeLine: 'Iron Greaves' }],
        },
      },
    });
    expect(result.ok && result.value.name).toBe('Character1');
    expect(result.ok && JSON.stringify(result.value.character)).not.toContain('Character1');
    expect(refusalText(prepareCharacter(door({})))).toMatch(/^bad-import: .* holds no character/u);
  });

  it('gets an empty list for a skill and a support with no properties, and names both', () => {
    const support = { typeLine: 'Martial Tempo', support: true } as const;
    const skills = [{ typeLine: 'Ice Shot', socketedItems: [support] }, gem('Barrage')] as const;
    const { character, missing } = ready({ character: poe2({ skills }) });
    expect(character).toMatchObject({
      skills: [{ properties: [], socketedItems: [{ properties: [] }] }, { typeLine: 'Barrage' }],
    });
    expect(missing).toEqual([
      'the JSON has no `properties` of these gems, so PoB counts them at level 20 and quality 0: Ice Shot, Martial Tempo',
    ]);
  });
});

describe('a text that is no character', () => {
  it('is refused with the reason and never quoted', () => {
    const texts: readonly (readonly [string, RegExp])[] = [
      ['', /it is no JSON, or only a part of one/u],
      ['{"name":"Character1","equipment":[', /it is no JSON, or only a part of one/u],
      ['["Character1"]', /it is no JSON object/u],
      [`"${'a'.repeat(10_485_760)}"`, /it is over 10 MB/u],
      [JSON.stringify(poe2({ level: 'Character1' })), /does not read as a character\. level: /u],
      [JSON.stringify(poe2({ equipment: ['Character1'] })), /equipment\.0: /u],
      [JSON.stringify(poe2({ passives: 'Character1' })), /passives: /u],
      [JSON.stringify(poe2({ name: '' })), /it has no name/u],
    ];
    for (const [text, reason] of texts) {
      const told = refusalText(prepareCharacter(text, 'poe2'));
      expect(told).toMatch(/^bad-import: This JSON cannot be imported: .*No build is held\./u);
      expect(told).toMatch(reason);
      expect(told).not.toContain('Character1');
    }
  });

  it('is read behind a byte order mark', () => {
    expect(prepareCharacter(`\u{FEFF}${JSON.stringify(poe2())}`).ok).toBe(true);
  });
});

describe("the Squire's list", () => {
  const gear = [{ id: 'a', inventoryId: 'MercenaryCompanionGloves', typeLine: 'Mitts' }];
  const read = (squire: unknown): unknown => {
    const made = prepareCharacter(JSON.stringify(poe2({ squire })));
    return made.ok && made.value.game === 'poe2' ? made.value.character.squire : 'refused';
  };

  it.each([
    ['a list', gear, gear],
    ['null, as GGG writes what is not there', null, undefined],
    ['a map, which no reader here knows', { gloves: gear[0] }, null],
    ['a list of other things', [5], null],
  ])('of %s does not stop the import', (_, given, came) => {
    expect(read(given)).toEqual(came);
  });

  it('that cannot be read is told, with a Squire in the build or not', () => {
    const made = prepareCharacter(JSON.stringify(poe2({ squire: 5 })));
    const { facts } = corpusState('p2-made-two-sets');
    const gaps = made.ok
      ? gapsOf(made.value, { facts, placed: [], unknownGems: [], unusable: [] })
      : [];
    expect(gaps.find(({ what }) => what === 'the gear of the Squire')?.reason).toMatch(
      /^the `squire` list of the JSON could not be read/u,
    );
  });
});
