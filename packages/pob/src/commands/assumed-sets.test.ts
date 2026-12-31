// @layer unit. Which weapon sets of a character's skills PoB assumed, over the texts of the builds since the import.
import { describe, expect, it } from 'vitest';
import type { PobBuild } from '../builds/build.ts';
import { groupWith } from '../compare/compare.testkit.ts';
import type { Change } from '../engine/protocol.ts';
import { assumedSets, assumedSetsOf } from './assumed-sets.ts';

type Skill = readonly [name: string, sets: '1' | '2' | '12'];

const xmlOf = (...skills: readonly Skill[]): string => {
  const rows = skills.map(
    ([name, sets]) =>
      `<Skill set1="${String(sets.includes('1'))}" set2="${String(sets.includes('2'))}"><Gem skillId="${name}Player" gemId="gems/${name}"/></Skill>`,
  );
  return `<PathOfBuilding2><Skills activeSkillSet="1"><SkillSet id="1">${rows.join('')}</SkillSet></Skills></PathOfBuilding2>`;
};
const textOf = (...skills: readonly Skill[]) => ({ xml: xmlOf(...skills) });

/** Of the groups at the first `count` places those that are assumed. */
const assumedAt = (
  { isAssumed }: Pick<ReturnType<typeof assumedSets>, 'isAssumed'>,
  count: number,
): readonly number[] =>
  Array.from({ length: count }, (_, at) => at + 1).filter((position) =>
    isAssumed(groupWith(['x'], { position, weaponSets: [1, 2] })),
  );

const onSecond = (group: number | 'all'): Change => ({ kind: 'weapon-sets', group, sets: [2] });

describe('the weapon sets of an import', () => {
  it('are all assumed, but for the skill of a weapon, which stands in the set of the weapon', () => {
    const sets = assumedSets(textOf(['Mark', '12'], ['Smite', '1']), []);

    expect(assumedAt(sets, 2)).toEqual([1, 2]);
    const own = { weaponSets: [2], slot: 'Weapon 1 Swap', grantedBy: 'Doom Blow, Omen Sceptre' };
    expect(sets.isAssumed(groupWith(['Discipline'], own))).toBe(false);
    expect(sets.isAssumed(groupWith(['Arc'], { weaponSets: null }))).toBe(false);
  });

  it('are not where a change set them, also once the group stands elsewhere', () => {
    const imported = textOf(['Smite', '12'], ['Mark', '12'], ['Mark', '12']);
    const set = textOf(['Smite', '12'], ['Mark', '12'], ['Mark', '2']);
    const now = textOf(['Mark', '12'], ['Mark', '2'], ['Banner', '12']);

    const sets = assumedSets(now, [
      { before: set, after: now, changes: [{ kind: 'empty', slot: 'Weapon 1' }] },
      { before: imported, after: set, changes: [onSecond(3)] },
    ]);

    expect(assumedAt(sets, 3)).toEqual([1, 3]);
    expect(sets.isWhole).toBe(true);
  });

  it('stay assumed for a skill that a change of all skills could not move', () => {
    const before = textOf(['Smite', '1'], ['Mark', '12']);
    const after = textOf(['Smite', '1'], ['Mark', '2']);
    const sets = assumedSets(after, [{ before, after, changes: [onSecond('all')] }]);

    expect(assumedAt(sets, 2)).toEqual([1]);
  });

  it('are known of a new group that was made with its sets, and of no other new one', () => {
    const before = textOf(['Smite', '1']);
    const after = textOf(['Smite', '1'], ['Mark', '2'], ['Banner', '12']);
    const group = (name: string) =>
      ({
        kind: 'skill-group',
        gems: [{ gem: `gems/${name}`, level: 20, quality: 0, on: 'on' }],
      }) as const;
    const changes = [{ ...group('Mark'), weaponSets: [2] as const }, group('Banner')];

    expect(assumedAt(assumedSets(after, [{ before, after, changes }]), 3)).toEqual([1, 3]);
  });
});

describe('the builds since the import', () => {
  const build = (id: string, over: Partial<PobBuild> = {}): PobBuild => ({
    ...{ id, game: 'poe2', label: id, source: { kind: 'import' }, xml: xmlOf(['Mark', '12']) },
    ...{ loadedAtMs: 0, fileStamp: null, measured: null },
    ...over,
  });
  type Made = Parameters<typeof assumedSetsOf>[1]['made'];
  const askWith = async (made: Made, asked: PobBuild, ...held: readonly PobBuild[]) => {
    const get = async (id: string) => Promise.resolve(held.find((each) => each.id === id) ?? null);
    const found = await assumedSetsOf(asked, { get, made });
    if (!found.ok) {
      throw new Error(found.error.message);
    }
    const sets = found.value;
    return sets && { assumed: assumedAt(sets, 2), isWhole: sets.isWhole };
  };
  const ask = async (asked: PobBuild, ...held: readonly PobBuild[]) =>
    askWith(async () => Promise.reject(new Error('no group moved')), asked, ...held);
  const changed = build('b2', {
    source: { kind: 'change', parent: 'b1', changes: [onSecond(1)] },
    xml: xmlOf(['Mark', '2'], ['Smite', '1']),
    pointsAtLeast: { tree: 1 },
  });

  it('are read back to it, and a build of no character has no assumed set', async () => {
    expect(await ask(changed, build('b1'))).toEqual({ assumed: [2], isWhole: true });

    const code = build('b1', { source: { kind: 'code' } });
    expect(await ask(code)).toBeNull();
    expect(await ask(changed, code)).toBeNull();
  });

  const EMPTIED = { kind: 'empty', slot: 'Helmet' } as const;
  const unhelmed = (position: number, ...skills: readonly Skill[]): PobBuild =>
    build('b2', {
      source: { kind: 'change', parent: 'b1', changes: [EMPTIED, onSecond(position)] },
      xml: xmlOf(...skills),
      pointsAtLeast: { tree: 1 },
    });
  const helmed = build('b1', { xml: xmlOf(['Link', '12'], ['Mark', '12'], ['Banner', '12']) });

  // The position in a change is the one at its moment: the group of the helmet is gone by then.
  it.each([
    ['the one it set is not assumed', unhelmed(1, ['Mark', '2'], ['Banner', '12']), [2]],
    ['the one before it stays assumed', unhelmed(2, ['Mark', '12'], ['Banner', '2']), [1]],
  ])(
    'name a group by its place once the changes before it are made: %s',
    async (_, now, assumed) => {
      const asked: unknown[] = [];
      const made: Made = async ({ id }, changes) => {
        asked.push([id, changes]);
        return Promise.resolve(textOf(['Mark', '12'], ['Banner', '12']));
      };

      expect(await askWith(made, now, helmed)).toEqual({ assumed, isWhole: true });
      expect(asked).toEqual([['b1', [EMPTIED]]]);
    },
  );

  it('claim no choice where the place at that moment cannot be read', async () => {
    const now = unhelmed(1, ['Mark', '2'], ['Banner', '12']);

    const notMade = await askWith(async () => Promise.resolve(null), now, helmed);
    expect(notMade).toEqual({ assumed: [1, 2], isWhole: false });
    expect(await ask(now)).toEqual({ assumed: [1, 2], isWhole: false });
  });

  it('that are held no more are told as not known', async () => {
    expect(await ask(changed)).toEqual({ assumed: [2], isWhole: false });
  });
});
