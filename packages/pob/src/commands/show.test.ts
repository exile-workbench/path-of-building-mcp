// @layer unit. The parts of a build in the names and ids the other commands take, long ones in pages.
import { describe, expect, it } from 'vitest';
import { aPassive } from '../engine/passive.testkit.ts';
import { corpusState, gem } from '../answers/answers.testkit.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { fakeDoors } from '../doors/doors.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, EquippedItem } from '../engine/protocol.ts';
import { bench, twoGroups, twoSetsWorld } from './commands.testkit.ts';
import { CHARACTER, importing } from './importing.testkit.ts';

const show = async (part: string, facts: Partial<BuildFacts>, page?: number): Promise<string> => {
  const t = bench({ world: twoSetsWorld(facts) });
  const id = await t.load();
  return t.text('show', { build_id: id, part, ...(page === undefined ? {} : { page }) });
};

const item = (slot: string, over: Parameters<typeof equippedItem>[0] = {}): EquippedItem =>
  equippedItem({
    ...{ slot, name: 'Corpus Loop', base: 'Iron Ring' },
    lines: [{ text: '+60 to maximum Life', section: 'explicit', understood: true }],
    ...over,
  });

describe('show', () => {
  it('items marks what gives nothing and what PoB does not understand', async () => {
    const unread = { text: 'Projectiles Return to you', section: 'explicit', understood: false };
    const text = await show('items', {
      items: [
        item('Ring 1', { lines: [unread] }),
        item('Ring 2', { use: 'disabled', useCause: "Thief's Torment" }),
        item('Jewel 1', { use: 'over-limit', useCause: 'The Adorned, limited to 1' }),
        item('Charm 1', { use: 'switched-off', name: '', base: 'Thawing Charm', rarity: 'MAGIC' }),
      ],
    });
    expect(text).toContain(
      'Ring 1: Corpus Loop, Iron Ring (rare) [id i000000000000]\n  - explicit: Projectiles Return to you [PoB does not understand this line, it counts for nothing]',
    );
    expect(text).toContain('Charm 1: Thawing Charm (magic), switched off: it gives nothing');
    expect(text).toContain("(rare), its slot is forbidden by Thief's Torment: it gives nothing");
    expect(text).toContain(
      '(rare), more of these are worn than count: The Adorned, limited to 1: it gives nothing',
    );
    expect(text).toContain('What these numbers stand on:');
  });

  it('items prints the id of every item, worn or not', async () => {
    const worn = item('Ring 1', { id: 'i111111111111', use: 'switched-off' });
    const spare = {
      ...item('Ring 1', { id: 'i222222222222', name: 'Spare Loop' }),
      slot: null,
      use: 'not-worn',
      useCause: null,
    } as const;
    const t = bench({ world: twoSetsWorld({ items: [worn], spareItems: [spare] }) });
    const answer = await t.run('show', { build_id: await t.load(), part: 'items' });

    expect(answer).toMatchObject({
      ok: true,
      data: { items: [{ id: 'i111111111111' }, { id: 'i222222222222', slot: null }] },
    });
    expect(answer.ok ? answer.text : '').toContain(
      [
        'Ring 1: Corpus Loop, Iron Ring (rare), switched off: it gives nothing [id i111111111111]',
        '  - explicit: +60 to maximum Life',
        'Not worn: Spare Loop, Iron Ring (rare) [id i222222222222]',
        '  - explicit: +60 to maximum Life',
      ].join('\n'),
    );
  });

  it('skills prints names and ids that `change` takes', async () => {
    const t = bench({ world: twoSetsWorld(twoGroups()) });
    const id = await t.load();
    const text = await t.text('show', { build_id: id, part: 'skills' });
    expect(text).toContain('skill #1.1 "Lightning Arrow", the main skill of the build');
    expect(text).toContain('skill #1.2 "Lightning Rod"\n');
    expect(text).toContain('Group 2: in Gloves\n  - skill #2.1 "Barrage"');
    const changed = await t.text('change', {
      build_id: id,
      changes: [{ kind: 'main-skill', skill: '#2.1' }],
    });
    expect(changed).toContain('made: main skill Barrage, it was Lightning Arrow');
  });

  it('skills names a switched-off gem and a group with no active skill', async () => {
    const [first] = corpusState('p2-made-two-sets').facts.skillGroups;
    const off = { ...gem('Barrage'), enabled: false, quality: 20 };
    const groups = first === undefined ? [] : [{ ...first, skills: [], gems: [off] }];
    expect(await show('skills', { skillGroups: groups })).toContain(
      '  - no active skill\n  - gems: Barrage level 20 quality 20 switched off',
    );
  });

  it('skills marks the weapon sets PoB assumed for an imported character, and no other build', async () => {
    const [first] = corpusState('p2-made-two-sets').facts.skillGroups;
    const skillGroups = first === undefined ? [] : [{ ...first, weaponSets: [1, 2] }];
    const t = importing(fakeDoors(), { skillGroups });
    t.answer();
    const skillsOf = async (id: string) => t.text('show', { build_id: id, part: 'skills' });
    const imported = /b[0-9a-f]{12}/u.exec(await t.text('load', CHARACTER))?.[0] ?? 'none';

    const text = await skillsOf(imported);
    expect(text).toContain('weapon set 1 and 2 (assumed)\n');
    expect(text).toContain(
      'A weapon set with "(assumed)" is not the character\'s own choice: the game does not tell it, Path of Building took each set the weapons allow, and no change set it since. A `weapon-sets` change sets it',
    );
    const saved = await skillsOf(await t.load('saved'));
    expect(saved).toContain('weapon set 1 and 2\n');
    expect(saved).not.toContain('assumed)');
  });

  it('passives puts notables first and equal small ones in one row', async () => {
    const text = await show('passives', {
      passives: {
        allocated: [
          aPassive(1, 'Damage', { type: 'Normal' }),
          aPassive(2, 'Blur', { type: 'Notable', weaponSet: 2 }),
          aPassive(3, 'Damage', { type: 'Normal' }),
        ],
        asked: [1, 2, 3, 4],
        questRewards: null,
        unknown: [4],
      },
    });
    expect(text).toContain(
      [
        'Unknown to this PoB, they give nothing: 1 [id 4]',
        '- Blur (Notable, weapon set 2): 10% increased Damage [id 2]',
        '- 2x Damage (Normal): 10% increased Damage [id 1, 3]',
      ].join('\n'),
    );
  });

  it('config names an option at the default of PoB as that, not as set', async () => {
    const input = new Map<string, string | boolean>([
      ['enemyIsBoss', 'Pinnacle'],
      ['conditionEnemyShocked', true],
    ]);
    const config = {
      input,
      defaults: ['enemyIsBoss'],
      placeholder: new Map(),
      customMods: [],
      read: [],
    };
    const t = bench({ world: twoSetsWorld({ config }) });
    const text = await t.text('show', { build_id: await t.load(), part: 'config' });
    expect(text).toMatch(/Set in the active config set:\n- conditionEnemyShocked [^\n]*\n/u);
    expect(text).toMatch(
      /At the default of Path of Building, not set in the build:\n- enemyIsBoss [^\n]* = Pinnacle/u,
    );
  });

  it('config tells what is set from what PoB assumes', async () => {
    const text = await show('config', {
      config: {
        input: new Map<string, string | boolean>([
          ['enemyIsBoss', 'Uber'],
          ['conditionEnemyShocked', true],
        ]),
        defaults: [],
        placeholder: new Map<string, string | number>([
          ['enemyLevel', 84],
          ['enemyIsBoss', 'Pinnacle'],
        ]),
        customMods: [{ title: 'Mine', enabled: false, text: '^110% more Damage\n\n+5 to Level' }],
        read: [],
      },
    });
    expect(text).toContain(
      [
        'Set in the active config set:',
        '- enemyIsBoss "Is the enemy a Boss?" = Uber, the choice Uber',
        '- conditionEnemyShocked "Is the enemy Shocked?" = yes',
        'Assumed by PoB while nothing is set:',
        '- enemyLevel "Enemy Level" = 84',
        'Modifiers typed by hand, under the title Mine, switched off:',
        '- 10% more Damage',
        '- +5 to Level',
      ].join('\n'),
    );
  });

  it('items names both slots at an unread line of two worn copies and prints it once', async () => {
    const speed = { section: 'explicit', understood: true };
    const returns = { text: 'Projectiles Return to you', section: 'explicit', understood: false };
    const copy = { name: 'Greentusk', base: 'Sanctuary Sword', rarity: 'UNIQUE' };
    const text = await show('items', {
      items: [
        item('Weapon 1', {
          ...copy,
          lines: [{ ...speed, text: '12% increased Attack Speed' }, returns],
        }),
        item('Weapon 2', {
          ...copy,
          lines: [{ ...speed, text: '14% increased Attack Speed' }, returns],
        }),
        // Another item with the line has a row of its own.
        item('Ring 1', { lines: [returns] }),
      ],
    });

    expect(text).toContain(
      [
        'Weapon 1: Greentusk, Sanctuary Sword (unique) [id i000000000000]',
        '  - explicit: 12% increased Attack Speed',
        '  - explicit: Projectiles Return to you [PoB does not understand this line here and in Weapon 2, it counts for nothing]',
        'Weapon 2: Greentusk, Sanctuary Sword (unique) [id i000000000000]',
        '  - explicit: 14% increased Attack Speed',
        '  - unread lines that stand under Weapon 1 already: 1',
        'Ring 1: Corpus Loop, Iron Ring (rare) [id i000000000000]',
        '  - explicit: Projectiles Return to you [PoB does not understand this line, it counts for nothing]',
      ].join('\n'),
    );
  });

  it('gives a long part in pages of whole rows, the page first and the basis once', async () => {
    const items = Array.from({ length: 300 }, (_, at) => item(`Jewel ${String(at)}`));
    const pages = await Promise.all([1, 2, 3].map(async (page) => show('items', { items }, page)));
    const slots = pages.flatMap(
      (page) => page.match(/^Jewel \d+(?=: .*\n {2}- explicit: \+60)/gmu) ?? [],
    );
    expect(pages.every((page) => page.length <= TEXT_LIMIT)).toBe(true);
    expect(pages.map((page) => /^Page \d/u.exec(page)?.[0])).toEqual([
      'Page 1',
      'Page 2',
      'Page 3',
    ]);
    expect(pages.map((page) => page.includes('Main skill: Lightning Arrow'))).toEqual([
      true,
      false,
      false,
    ]);
    expect(pages[0]?.split('\n').at(-1)).toMatch(
      /^\d+ more rows? follows?: the same `show` call with `page` 2 shows the next ones$/u,
    );
    expect(slots).toEqual(items.slice(0, slots.length).map(({ slot }) => slot));
    expect(slots.length).toBeGreaterThan(200);
  });
});
