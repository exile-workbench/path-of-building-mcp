// @layer unit. The tree of another held build reaches the engine as PoB saves that build, and the words for the kinds that carry a state.
import { describe, expect, it } from 'vitest';
import type { AskedChange } from '../changes/change.ts';
import { bench, twoSetsWorld } from './commands.testkit.ts';
import { changeText } from './change-words.ts';

const { state } = twoSetsWorld();
const SAVED = `<PathOfBuilding2><Notes>a name</Notes><Tree><Spec title="" nodes="7"/></Tree></PathOfBuilding2>`;

describe('a tree of another build', () => {
  it('is taken from the save PoB makes of that build, with nothing that names a player', async () => {
    const refused = { code: 'not-applied', message: 'PoB did not take it' } as const;
    const t = bench({
      world: {
        ...twoSetsWorld(),
        told: (changes) => (changes.some(({ kind }) => kind === 'tree') ? { refused } : {}),
      },
      before: async (request) =>
        Promise.resolve(
          request.op === 'measure' && request.changes[0]?.kind === 'sets'
            ? {
                ok: true,
                value: { xml: SAVED, outputs: new Map(), facts: state.facts, writesRefused: 0 },
              }
            : null,
        ),
    });
    const [mine, other] = [await t.load('mine'), await t.load('other')];
    const changes = [{ kind: 'tree', from_build_id: other }];

    expect(await t.text('try', { build_id: mine, changes })).toContain(`the tree of ${other}`);
    const asked = t.requests.flatMap((request) => (request.op === 'try' ? request.changes : []));
    const xml = `<PathOfBuilding2><Tree><Spec title="" nodes="7"></Spec></Tree><Items></Items></PathOfBuilding2>`;
    expect(asked).toEqual([{ kind: 'tree', xml, tree: 1 }]);
    const unknown = [{ kind: 'tree', from_build_id: 'b000000000000' }];
    expect(await t.text('try', { build_id: mine, changes: unknown })).toContain('unknown-build');
  });
});

describe('the words for a change', () => {
  it.each<{ readonly change: AskedChange; readonly text: string }>([
    {
      change: { kind: 'tree', fromBuildId: 'b1', stage: 'Late' },
      text: 'the tree of b1 at the stage Late',
    },
    {
      change: { kind: 'weapon-sets', skill: 'all', sets: [2] },
      text: 'every skill that can run there, on weapon set 2',
    },
    {
      change: { kind: 'weapon-sets', skill: 'Arc', sets: [1, 2] },
      text: 'Arc in the weapon sets 1 and 2',
    },
    { change: { kind: 'skill-choices', skill: 'Arc', on: false }, text: 'Arc: off' },
    {
      change: {
        kind: 'skill-choices',
        skill: 'Arc',
        gem: 'Pierce',
        on: true,
        part: 'Beam',
        stages: 2,
      },
      text: 'Arc: Pierce on, part "Beam", 2 stages',
    },
    {
      change: { kind: 'skill-choices', skill: 'Arc', minion: 'Wolf', secondEffect: false },
      text: 'Arc: minion Wolf, second effect off',
    },
    {
      change: { kind: 'skill-group', gems: [{ name: 'Arc' }, { name: 'Pierce' }], weaponSets: [2] },
      text: 'a new group Arc, Pierce in the weapon sets 2',
    },
    {
      change: { kind: 'custom-mods', title: 'a', text: 'b', on: false },
      text: 'custom modifiers "a" off',
    },
    { change: { kind: 'custom-mods', title: 'a', text: null }, text: 'no custom modifiers "a"' },
  ])('$text', ({ change, text }) => {
    expect(changeText(change, state.facts)).toBe(text);
  });
});
