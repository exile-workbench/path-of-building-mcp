// @layer unit. A list of changes made whole or not at all, resolved one after another, read back, and what moved.
import { parseJson } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import { mainSkill } from '../answers/answers.testkit.ts';
import { bench, stagedFacts, twoGroups, twoSetsWorld } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

const uber = { kind: 'config', option: 'enemyIsBoss', value: 'Uber' } as const;
const shocked = { kind: 'config', option: 'conditionEnemyShocked', value: true } as const;
const barrage = { kind: 'main-skill', skill: 'Barrage' } as const;
const late = { kind: 'stage', title: 'Late' } as const;

const charm = (): Partial<BuildFacts> => ({
  flasks: [{ slot: 'Charm 1', kind: 'charm', name: 'Thawing Charm', on: false }],
});

const started = async (world: World): Promise<Bench & { readonly id: string }> => {
  const t = bench({ world });
  return { ...t, id: await t.load() };
};

const change = async (
  t: Bench & { readonly id: string },
  ...changes: readonly unknown[]
): Promise<string> => t.text('change', { build_id: t.id, changes });

/** The last changes the engine measured: the saved text is loaded once more after them. */
const lastSent = ({ requests }: Bench): Bench['requests'][number] | undefined =>
  requests.findLast((each) => each.op === 'measure' && each.changes.length > 0);

describe('change with the kinds of S41', () => {
  const ring = {
    ...{ kind: 'item', slot: 'Ring 1' },
    text: 'Rarity: RARE\nDoom Loop\nGold Ring\n+50 to maximum Life',
  } as const;

  it('holds a build with the item, the passive and the config option of one list, in their order', async () => {
    const t = await started(twoSetsWorld());
    const text = await change(t, ring, { kind: 'passive', add: 'heavy buffer' }, uber);
    const made = /New build (b[0-9a-f]{12})/u.exec(text)?.[1] ?? 'none';

    expect(text).toContain('- made: Doom Loop, Gold Ring in Ring 1');
    expect(text).toContain('- made: passive heavy buffer');
    expect(text).toContain('- made: enemyIsBoss = Uber, it was');
    expect(lastSent(t)).toMatchObject({
      changes: [{ kind: 'item' }, { kind: 'passive', path: [{ id: 1 }, { id: 10 }] }, uber],
    });
    expect(await t.text('show', { build_id: made, part: 'items' })).toContain('Doom Loop');
  });

  it('holds nothing when one name is unknown or PoB does not take the list', async () => {
    const t = await started({
      ...twoSetsWorld(),
      told: (changes) =>
        changes.some((each) => each.kind === 'passive')
          ? { refused: { code: 'does-not-fit', message: 'no way leads to it' } }
          : {},
    });

    expect(await change(t, ring, { kind: 'passive', add: 'Heavy Bufer' })).toMatch(
      /^unknown-passive: .*\nhint: the closest ones: "Heavy Buffer"/u,
    );
    expect(await change(t, ring, { kind: 'passive', add: 'Heavy Buffer' })).toMatch(
      /^does-not-fit: .*no way leads to it/u,
    );
    expect(await change(t, ring, { kind: 'empty', slot: 'ring 1' })).toMatch(
      /^bad-arguments: The list changes the item in the slot ring 1 twice/u,
    );
    expect(t.pob.state().builds).toMatchObject({ held: 1 });
  });

  it('writes the numbers it measured into the record of the new build', async () => {
    const t = await started({
      ...twoSetsWorld(),
      moved: ({ config }) => ({ Life: config.input.get('enemyIsBoss') === 'Uber' ? 1700 : 1800 }),
    });
    const made = /New build (b[0-9a-f]{12})/u.exec(await change(t, uber))?.[1] ?? 'none';
    const file = [...t.disk.files].find(([path]) => path.endsWith(`${made}.json`))?.[1].text;

    expect(parseJson(file ?? '', z.unknown(), 'stored build')).toMatchObject({
      value: { measured: { outputs: { Life: 1700 } } },
    });
  });

  it('holds no build when the saved text reads other numbers than were measured', async () => {
    const { enemy } = twoSetsWorld().state.facts;
    const t = await started({
      ...twoSetsWorld(),
      reread: { enemy: { ...enemy, level: 1 } },
      moved: (facts) => (facts.enemy.level === 1 ? { FireResist: 80, Life: 1 } : {}),
    });
    const before = [...t.disk.files.entries()];

    expect(await change(t, uber)).toMatch(
      /^not-applied: .*no build was made\. 2 outputs differ: FireResist, Life\.\nhint: `try`/u,
    );
    expect([...t.disk.files.entries()]).toEqual(before);
    expect(t.pob.state().builds).toMatchObject({ held: 1 });
  });
});

describe('change', () => {
  it('applies none when one is refused', async () => {
    const t = await started(twoSetsWorld(twoGroups()));
    const before = [...t.disk.files.entries()];
    const asked = t.requests.length;
    const text = await change(t, uber, shocked, { kind: 'main-skill', skill: 'Barage' });
    expect(text).toBe(
      'unknown-skill: This build has no active skill "Barage", nothing was changed.\nhint: the closest ones: "Barrage", "Lightning Rod", "Lightning Arrow". `show` with part `skills` lists all',
    );
    expect([...t.disk.files.entries()]).toEqual(before);
    expect(t.pob.state().builds).toMatchObject({ held: 1, broken: [] });
    const sent = t.requests.slice(asked).flatMap((each) => ('changes' in each ? each.changes : []));
    expect(sent).toEqual([]);
  });

  it('holds the result as a new build and leaves the old one', async () => {
    const t = await started({
      ...twoSetsWorld(charm()),
      moved: ({ config, flasks }) => ({
        ...(config.input.get('enemyIsBoss') === 'Uber' ? { CombinedDPS: 600, Life: 1700 } : {}),
        ...(flasks[0]?.on === true ? { ColdResist: 60, Hidden: 1 } : {}),
      }),
    });
    const before = [...t.disk.files.values()].map(({ text }) => text);
    const text = await change(t, uber, { kind: 'flask', slot: 'charm 1', on: true });
    const id = /^New build (b[0-9a-f]{12})/u.exec(text)?.[1] ?? '';
    expect(id).not.toBe(t.id);
    expect(text).toContain(
      '- made: enemyIsBoss = Uber, it was not set\n- made: Charm 1 (Thawing Charm) on, it was off',
    );
    const moved = text.split('\n').filter((line) => line.includes(': from '));
    expect(moved[0]).toBe(
      '- Lightning Arrow, everything the skill does per second: from 1,217 to 600, -616.78 (-50.69%)',
    );
    expect(moved.at(-1)).toMatch(/^- (?:Life|Cold resistance): from .*\+/u);
    expect(text).toContain('Outputs outside the main numbers that moved too, 1: Hidden');
    expect(text).toContain('What these numbers stand on:');
    expect([...t.disk.files.values()].map(({ text: held }) => held)).toEqual(
      expect.arrayContaining(before),
    );
    expect(await t.text('stats', { build_id: id, names: ['Hidden'] })).toContain('- Hidden: 1');
    expect(await t.text('stats', { build_id: t.id, names: ['Hidden'] })).toContain(
      'PoB does not compute Hidden here',
    );
  });

  it('that the build holds already makes no new one', async () => {
    const t = await started(twoSetsWorld(charm()));
    const text = await change(
      t,
      { kind: 'flask', slot: 'Charm 1', on: false },
      { kind: 'config', option: 'usePowerCharges', value: false },
    );
    expect(text.startsWith(`Already so: build ${t.id}`)).toBe(true);
    expect(text).toContain('it holds every change of the list, no new build was made');
    expect(t.pob.state().builds?.held).toBe(1);
    expect(await change(t, uber, { kind: 'flask', slot: 'Charm 1', on: false })).toMatch(
      /^New build [\s\S]*- already so: Charm 1 \(Thawing Charm\) off/u,
    );
  });

  it('gives the id to go on with in one form, for a new build, one that is so already and an empty list', async () => {
    const t = await started(twoSetsWorld(charm()));
    const off = { kind: 'flask', slot: 'Charm 1', on: false };
    const read = async (changes: readonly unknown[]) => {
      const done = await t.run('change', { build_id: t.id, changes });
      const { build_id: id } = z.object({ build_id: z.string() }).parse(done.ok ? done.data : null);
      const [first = ''] = (done.ok ? done.text : '').split('\n');
      return { id, told: /Give (b[0-9a-f]{12}) as `build_id`/u.exec(first)?.[1], first };
    };
    const [made, same, none] = [await read([uber]), await read([off]), await read([])];

    expect(made.told).toBe(made.id);
    expect(made.id).not.toBe(t.id);
    expect([same.told, same.id, none.told, none.id]).toEqual([t.id, t.id, t.id, t.id]);
    expect(none.first).toMatch(/^Already so: .*, no change was asked, no new build was made\./u);
    expect(await t.text('try', { build_id: t.id, changes: [] })).toMatch(
      /^bad-arguments: .*changes: the list is empty: it takes one change or more/u,
    );
  });

  it('of an option nothing in the build reads says so where nothing moves', async () => {
    const { config } = twoSetsWorld().state.facts;
    const t = await started(twoSetsWorld({ config: { ...config, read: [] } }));
    const text = await change(t, shocked);
    expect(text).toContain(
      'No output of Path of Building moved at all. Nothing in this build reads the config option conditionEnemyShocked',
    );
    expect(text).not.toContain('No reason was looked for');
  });

  it('that moves nothing at all says that no reason was looked for', async () => {
    const t = await started(twoSetsWorld());
    expect(await change(t, shocked)).toContain('No output of Path of Building moved at all');
  });

  it('resolves what comes after a stage against that stage', async () => {
    const t = await started(twoSetsWorld({ ...stagedFacts(), ...twoGroups() }));
    const boss = { kind: 'config', option: 'enemyIsBoss', value: 'Boss' } as const;
    const text = await change(t, late, boss, barrage);
    expect(text).toMatch(/^unknown-skill: 2 active skills .*"Barrage"/u);
    const ids = await change(t, late, { kind: 'main-skill', skill: '#3.1' });
    expect(ids).toMatch(/^unknown-skill: The skill id #3\.1 is of the build before/u);
    const rod = { kind: 'main-skill', skill: 'lightning rod' } as const;
    const done = await change(t, late, rod, uber);
    expect(done).toContain('- made: stage "Late"\n- made: main skill Lightning Rod');
    expect(lastSent(t)).toMatchObject({
      changes: [
        { kind: 'stage', tree: 3, items: 3, skills: 3, config: 1 },
        { kind: 'main-skill', group: 1, skill: 2 },
        { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
      ],
    });
    expect(done).toContain('PoB estimated it from the passives of this tree');
  });

  it('reads the config of a stage with a config set of its own before it calls a value present', async () => {
    const { sets } = stagedFacts();
    const facts = {
      sets: { ...(sets ?? twoSetsWorld().state.facts.sets) },
      config: {
        input: new Map([['enemyIsBoss', 'Uber']]),
        defaults: [],
        placeholder: new Map(),
        customMods: [],
        read: [],
      },
    };
    const own = { ...facts, sets: { ...facts.sets, config: facts.sets.trees } };
    const t = await started(twoSetsWorld(own));
    expect(await change(t, late, uber)).toContain('- made: enemyIsBoss = Uber, it was Boss');
    const text = await change(t, { ...uber, value: 'None' }, late);
    expect(text).toMatch(/^bad-arguments: .*none was made\. enemyIsBoss = None: .*reads Boss/u);
    expect(text).toContain('put `stage` and `sets` first');
    expect(t.pob.state().builds?.held).toBe(2);
  });

  it('refuses two skills of one name with the ids that tell them apart', async () => {
    const t = await started(twoSetsWorld(twoGroups()));
    expect(await change(t, barrage)).toBe(
      'unknown-skill: 2 active skills of this build are "Barrage", nothing was changed.\nhint: name one by its id: #2.1 "Barrage" in Gloves; #3.1 "Barrage"',
    );
  });

  it('compares no figure of one skill with one of another', async () => {
    const t = await started(twoSetsWorld(twoGroups()));
    const text = await change(t, { kind: 'main-skill', skill: 'Lightning Rod' });
    expect(text).toMatch(
      /Lightning Arrow, everything the skill does per second: .*, now Lightning Rod, everything .*two figures that do not compare/u,
    );
  });

  it.each([
    ['of one use', null, 'Lightning Arrow, hit damage per second'],
    ['of a minion', 'Frostbearer', 'Lightning Arrow, hit damage per second'],
  ])(
    'names each skill where only one shows the figure, before it one %s',
    async (_, minion, before) => {
      const arrow = mainSkill('Lightning Arrow', { weaponSet: 1, showsAverage: true, minion });
      const t = await started({
        ...twoSetsWorld({ ...twoGroups(), mainSkill: arrow }),
        moved: ({ mainSkill: main }) => (main?.name === 'Lightning Rod' ? { TotalDPS: 677 } : {}),
      });
      const text = await change(t, { kind: 'main-skill', skill: 'Lightning Rod' });
      expect(text).toContain(`- ${before}: `);
      expect(text).toContain(
        'now Lightning Rod, hit damage per second: 677, two figures that do not compare',
      );
      expect(text).not.toMatch(/Lightning (?:Rod|Arrow)[^\n]*: from /u);
    },
  );

  it('of a stage names what the numbers stand on at both ends, not the titles alone', async () => {
    const t = await started({
      ...twoSetsWorld(stagedFacts()),
      after: (facts) =>
        facts.sets.trees.active === 3
          ? {
              identity: { ...facts.identity, level: 35 },
              enemy: { level: 82, boss: 'Uber' },
              mainSkill: mainSkill('Ice Shot', { weaponSet: 1 }),
              config: {
                ...facts.config,
                input: new Map<string, PobValue>([['buffFortification', true]]),
              },
            }
          : {},
    });
    const text = await change(t, { kind: 'stage', title: 'Late' });
    expect(text).toMatch(/^New build b[0-9a-f]{12} "level 35 Deadeye, Ice Shot, stage/u);
    expect(text).toMatch(/- Character: was level 88 [^\n]*; now level 35 /u);
    expect(text).toMatch(/- Enemy: was level 84, [^\n]*; now level 82, boss preset "Uber"/u);
    expect(text).toContain('- Config option buffFortification: was not set; now yes');
    expect(text).toContain('a loss below does not say that these sets are weaker');
    expect(text).toContain('but for the changes and the differences above');
    expect(await t.text('builds', {})).toContain('"level 35 Deadeye, Ice Shot, stage');
  });

  it('that moves nothing it stands on but what was asked says so', async () => {
    const t = await started(twoSetsWorld());
    const text = await change(t, { kind: 'config', option: 'usePowerCharges', value: true });
    expect(text).toContain('stood on the same but for the changes above');
    expect(text).not.toContain('differs');
  });

  it('names the items the parent lost in every answer about the new build and those made of it', async () => {
    const nothing = { gems: [], items: [], elsewhere: [], mainSkill: null };
    const bow = { slot: 'Weapon 1', name: 'Corpus Bow, Bogus Bow', why: 'unread' } as const;
    const t = bench({
      world: {
        ...twoSetsWorld({ ...twoGroups(), lost: { ...nothing, items: [bow] } }),
        reread: { lost: nothing },
      },
    });
    const parent = await t.load();
    const made = async (id: string, skill: string): Promise<readonly [string, string]> => {
      const text = await t.text('change', {
        build_id: id,
        changes: [{ kind: 'main-skill', skill }],
      });
      return [/^New build (b[0-9a-f]{12})/u.exec(text)?.[1] ?? '', text];
    };
    const [child] = await made(parent, 'Lightning Rod');
    const [grandchild, text] = await made(child, 'Lightning Arrow');
    const told = `1 items are not in the numbers since the load of ${parent}: Weapon 1: Corpus Bow, Bogus Bow`;
    expect(text).toContain(told);
    expect(text).not.toContain('Warnings the build did not have before');
    for (const id of [child, grandchild]) {
      expect(await t.text('stats', { build_id: id })).toContain(told);
      expect(await t.text('check-config', { build_id: id })).toContain(told);
      expect(await t.text('show', { build_id: id, part: 'items' })).toContain(
        `Weapon 1: Corpus Bow, Bogus Bow, not in this build since the load of ${parent}: it gives nothing`,
      );
    }
    expect(await t.text('stats', { build_id: parent })).not.toContain('since the load');
  });

  it('compares no cost of one skill with the cost of another', async () => {
    const t = await started({
      ...twoSetsWorld(twoGroups()),
      moved: ({ mainSkill: main }) =>
        main?.name === 'Lightning Rod' ? { ManaPerSecondCost: 0, ColdResist: 1 } : {},
    });
    const text = await change(t, { kind: 'main-skill', skill: 'Lightning Rod' });
    expect(text).toMatch(
      /- Lightning Arrow, mana cost per second: 79\.35, now Lightning Rod, mana cost per second: 0, two figures that do not compare/u,
    );
    expect(text).not.toMatch(/ost[^\n]*: from /u);
    expect(text).toMatch(/- Cold resistance: from .* to 1%/u);
  });

  it('switches single sets by title', async () => {
    const t = await started(twoSetsWorld(stagedFacts()));
    const text = await change(t, { kind: 'sets', items: 'Late' });
    expect(text).toContain('- made: sets items "Late"');
    expect(text).not.toContain('PoB estimated');
    expect(lastSent(t)).toMatchObject({ changes: [{ kind: 'sets', items: 3 }] });
    expect(text).toContain('the numbers mix stages');
    expect(await change(t, { kind: 'sets' })).toMatch(
      /^bad-arguments: .*takes at least one of `tree`/u,
    );
  });

  it.each([
    [
      [{ kind: 'config', option: 'enemyShocked', value: true }],
      /^unknown-option: .*\n.*conditionEnemyShocked/u,
    ],
    [[{ ...uber, value: 'Huge' }], /^bad-arguments: .*does not take "Huge"/u],
    [[uber, { ...uber, value: 'Boss' }], /^bad-arguments: .*the config option enemyIsBoss twice/u],
    [
      [{ kind: 'flask', slot: 'Flask 9', on: true }],
      /^bad-arguments: .*\n.*Charm 1 \(Thawing Charm\)/u,
    ],
  ])('refuses %j with the right value', async (changes, refusal) => {
    const t = await started(twoSetsWorld(charm()));
    expect(await change(t, ...changes)).toMatch(refusal);
    expect(t.pob.state().builds?.held).toBe(1);
  });

  it('of sets that names no set is refused, the engine would do nothing with it', async () => {
    const t = await started(twoSetsWorld(stagedFacts()));
    const before = t.requests.length;
    expect(await change(t, { kind: 'sets' })).toMatch(
      /^bad-arguments: .*takes at least one of `tree`/u,
    );
    expect(
      t.requests.slice(before).every((each) => each.op !== 'measure' || each.changes.length === 0),
    ).toBe(true);
  });

  it('that PoB refuses is said of the changes, not of the build', async () => {
    const t = bench({
      before: async (request) =>
        Promise.resolve(
          'changes' in request && request.changes.length > 0
            ? { ok: false, code: 'refused-by-pob', message: 'the slot is empty', printed: [] }
            : null,
        ),
    });
    const id = await t.load();
    expect(await t.text('change', { build_id: id, changes: [uber] })).toMatch(
      /^bad-arguments: Path of Building did not take the changes on build b.*the slot is empty\. Nothing was changed/u,
    );
    expect(t.pob.state().builds?.held).toBe(1);
  });
});
