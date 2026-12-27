// @layer unit. The caller's words for the kinds that carry a build's state, as the engine's changes.
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, sets } from '../answers/answers.testkit.ts';
import { createBuildStore } from '../builds/build-store.ts';
import { resolveSkill } from '../commands/skills.ts';
import { EngineChangeSchema } from '../engine/change-schema.ts';
import type { OpenChange, SkillGroup } from '../engine/protocol.ts';
import type { AskedBuildKind } from './build-words.ts';
import { resolveBuildKind, type BuildKindReaders, type OtherBuild } from './resolve-build-kinds.ts';

const OTHER: OtherBuild = {
  game: 'poe2',
  sets: {
    trees: sets(2, 'Early', 'Late'),
    items: sets(1, 'Early', 'Late'),
    skills: sets(1, 'Early', 'Late'),
    config: sets(1, 'Default'),
  },
  xml: `<PathOfBuilding2><Import lastCharacterHash="a name"/><Notes>a name</Notes>
    <Tree activeSpec="2"><Spec title="Early" nodes="1"/><Spec title="Late" nodes="2"><Notes>a name</Notes></Spec></Tree></PathOfBuilding2>`,
} as const;

const off = (held: SkillGroup, position: number): SkillGroup => ({
  ...{ ...held, position, enabled: false, skills: [], effects: [] },
});
const GROUPS: readonly SkillGroup[] = [
  { ...group([gem('Spark'), gem('Arc')]), position: 1 },
  off(group([gem('Haste')]), 2),
  off(group([gem('Grace')]), 3),
  off(group([gem('Grace')]), 4),
] as const;

const readers = (over: Partial<BuildKindReaders> = {}): BuildKindReaders => ({
  game: 'poe2',
  groups: GROUPS,
  other: async (id) =>
    Promise.resolve(
      id === 'b1'
        ? { ok: true, value: OTHER }
        : { ok: false, error: { code: 'unknown-build', message: `No build "${id}" is held.` } },
    ),
  skillOf: (asked) =>
    resolveSkill({ ...corpusState('p2-made-two-sets').facts, skillGroups: GROUPS }, asked),
  gemOf: (name) =>
    name === 'No Such'
      ? { ok: false, error: { code: 'unknown-gem', message: 'Path of Building has no such gem.' } }
      : { ok: true, value: `id of ${name}` },
  ...over,
});

const resolved = async (
  asked: AskedBuildKind,
  over: Partial<BuildKindReaders> = {},
): Promise<OpenChange | string> => {
  const answer = await resolveBuildKind(asked, readers(over));
  return answer.ok ? answer.value : `${answer.error.code}: ${answer.error.message}`;
};

describe('a tree of another build', () => {
  const cut = (title: string, nodes: string) => ({
    ...{ kind: 'tree', tree: 1 },
    xml: `<PathOfBuilding2><Tree><Spec title="${title}" nodes="${nodes}"></Spec></Tree><Items></Items></PathOfBuilding2>`,
  });

  it('is the active one, or the one of a stage, with nothing that names a player', async () => {
    expect(await resolved({ kind: 'tree', fromBuildId: 'b1' })).toEqual(cut('Late', '2'));
    expect(await resolved({ kind: 'tree', fromBuildId: 'b1', stage: 'Early' })).toEqual(
      cut('Early', '1'),
    );
  });

  it('reaches the stored record of the new build without the name of a player', async () => {
    const disk = new Map<string, string>();
    const store = createBuildStore({
      dir: 'D:\\builds',
      clock: { nowMs: () => 1 },
      files: {
        makeDir: async () => Promise.resolve(),
        listNames: async () => Promise.resolve([]),
        readBytes: async () => Promise.reject(new Error('nothing is read')),
        writeBytes: async (path, bytes) => {
          disk.set(path, new TextDecoder().decode(bytes));
          return Promise.resolve();
        },
        replaceFile: async () => Promise.resolve(),
        removeFile: async () => Promise.resolve(),
      },
    });
    const change = EngineChangeSchema.parse(await resolved({ kind: 'tree', fromBuildId: 'b1' }));

    await store.put({
      ...{ id: 'b0123456789ab', game: 'poe2', label: 'changed', xml: '<PathOfBuilding2/>' },
      source: { kind: 'change', parent: 'b000000000000', changes: [change] },
      fileStamp: null,
    });

    const [written = ''] = disk.values();
    expect(OTHER.xml).toContain('a name');
    expect(written).toContain('nodes=');
    expect(written).not.toMatch(/a name|Import|Notes/u);
    expect(EngineChangeSchema.safeParse({ ...change, xml: OTHER.xml }).success).toBe(false);
  });

  it('is refused for a build that is not held, a stage it has not, and the other game', async () => {
    expect(await resolved({ kind: 'tree', fromBuildId: 'b2' })).toBe(
      'unknown-build: No build "b2" is held.',
    );
    expect(await resolved({ kind: 'tree', fromBuildId: 'b1', stage: 'Maps' })).toContain(
      'unknown-stage: ',
    );
    expect(await resolved({ kind: 'tree', fromBuildId: 'b1' }, { game: 'poe1' })).toBe(
      'bad-arguments: The build b1 is of poe2, this one is of poe1: a tree does not go from one game to the other.',
    );
  });
});

describe('what is chosen for a skill', () => {
  const kind = 'skill-choices';

  it('is asked of its group and its place, and a switch is of the gem when one is named', async () => {
    const part = { part: 'Beam', stages: 3, minion: 'Wolf', secondEffect: false } as const;
    expect(await resolved({ kind, skill: 'arc', ...part })).toEqual({
      ...{ kind, group: 1, skill: 2, part: 'Beam', stages: 3, minion: 'Wolf', secondEffect: 'off' },
    });
    const his = { skill: 'Spark', minionSkill: 'Whirling Assault' } as const;
    expect(await resolved({ kind, ...his })).toEqual({
      ...{ kind, group: 1, skill: 1, minionSkill: 'Whirling Assault' },
    });
    expect(await resolved({ kind, skill: 'Spark', on: false })).toEqual({
      ...{ kind, group: 1, skill: 1, on: 'off' },
    });
    expect(await resolved({ kind, skill: 'Spark', gem: 'Pierce', on: true })).toEqual({
      ...{ kind, group: 1, skill: 1, gem: { gem: 'id of Pierce', on: 'on' } },
    });
    expect(await resolved({ kind, skill: 'Spark', gem: 'No Such', on: true })).toContain(
      'unknown-gem',
    );
  });

  it('finds a group that is off by its gem, to switch it on and for nothing else', async () => {
    expect(await resolved({ kind, skill: 'haste', on: true })).toEqual({
      ...{ kind, group: 2, skill: 1, on: 'on' },
    });
    expect(await resolved({ kind, skill: 'Haste', on: true, part: 'Beam' })).toBe(
      'unknown-skill: The group of "Haste" is switched off, and what can be chosen for it is known once it is on.',
    );
    expect(await resolved({ kind, skill: 'Haste', on: false })).toContain('unknown-skill');
    expect(await resolved({ kind, skill: 'Grace', on: true })).toContain('name-shared: 2 groups');
    expect(await resolved({ kind, skill: 'Wrath', on: true })).toContain('unknown-skill');
  });
});

describe('weapon sets, a new group and custom modifiers', () => {
  it('weapon sets go to the group of the skill, and PoE1 has none', async () => {
    const asked = { kind: 'weapon-sets', skill: 'Arc', sets: [2] } as const;
    expect(await resolved(asked)).toEqual({ kind: 'weapon-sets', group: 1, sets: [2] });
    const all = { ...asked, skill: 'All' };
    expect(await resolved(all)).toEqual({ kind: 'weapon-sets', group: 'all', sets: [2] });
    expect(await resolved(all, { game: 'poe1' })).toContain('has no weapon set of its own');
    expect(await resolved(asked, { game: 'poe1' })).toContain(
      'does-not-fit: This build is of poe1',
    );
  });

  it('a new group keeps what is left open, and its first unknown gem refuses it', async () => {
    const kind = 'skill-group';
    const gems = [{ name: 'Arc', level: 3, on: false }, { name: 'Pierce' }] as const;
    expect(await resolved({ kind, gems, weaponSets: [1] })).toEqual({
      kind,
      gems: [{ gem: 'id of Arc', level: 3, on: 'off' }, { gem: 'id of Pierce' }],
      weaponSets: [1],
    });
    expect(await resolved({ kind, gems }, { game: 'poe1' })).not.toHaveProperty('weaponSets');
    expect(await resolved({ kind, gems, weaponSets: [1] }, { game: 'poe1' })).toContain(
      'does-not-fit',
    );
    expect(await resolved({ kind, gems: [{ name: 'No Such' }] })).toContain('unknown-gem');
  });

  it('a block of custom modifiers is on unless it is said to be off, and null takes it away', async () => {
    const block = { kind: 'custom-mods', title: 'a', text: 'say "x"\nand <y>' } as const;
    expect(await resolved(block)).toEqual({ ...block, act: 'set', on: 'on' });
    expect(await resolved({ ...block, text: '', on: false })).toEqual({
      ...{ ...block, act: 'set', text: '', on: 'off' },
    });
    expect(await resolved({ ...block, text: null })).toEqual({
      ...{ kind: 'custom-mods', act: 'remove', title: 'a' },
    });
  });
});
