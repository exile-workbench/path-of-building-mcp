// @layer unit. `try` and `rank` with `also_in`: a change is measured in other states of the build too, against the build there.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { RowSchema } from '../measure/row.ts';
import { addedIdsOf, bench, twoSetsWorld } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';
import { take } from './rank.testkit.ts';

const SHOCKED = [{ kind: 'config', option: 'conditionEnemyShocked', value: true }] as const;
const EMPTY = [{ kind: 'empty', slot: 'Amulet' }] as const;

/** Heavy Buffer costs the cold resistance only where the enemy is shocked, and the build itself has less damage there. */
const world = (): World => ({
  ...twoSetsWorld(),
  moved: ({ config }) => ({
    ...(config.input.get('conditionEnemyShocked') === true ? { CombinedDPS: 1000 } : {}),
  }),
  told: (changes) => {
    const isShocked = changes.some((each) => each.kind === 'config');
    const ids = addedIdsOf(changes);
    if (ids.includes(10)) {
      const cold = isShocked ? { ColdResist: -60, MissingColdResist: 65 } : {};
      return { outputs: { CombinedDPS: isShocked ? 1500 : 3000, ...cold } };
    }
    return { outputs: ids.includes(11) ? { CombinedDPS: 1300 } : {} };
  },
});

const askedOf = ({ requests }: Bench) =>
  requests.flatMap((each) =>
    each.op === 'try' ? [each.changes.map(({ kind }) => kind).join(' + ')] : [],
  );

describe('try in other states', () => {
  it('names the worst state first, then a line for each with both ends read there', async () => {
    const t = bench({ world: world() });
    const answer = await t.run('try', {
      ...{ build_id: await t.load(), also_in: [SHOCKED, EMPTY] },
      ...take('Heavy Buffer'),
    });
    const [first, shocked, empty] = answer.ok ? answer.text.split('\n') : [];

    expect(first).toMatch(
      /^In the state "conditionEnemyShocked = true" this change BREAKS what it leaves whole as the build is given: Cold resistance \(%\), its cap is \d+ from -?\d+ to -60\. As the build is given: This change breaks nothing that Path of Building checks\. .*from 1,217 to 3,000/u,
    );
    expect(shocked).toMatch(
      /^In the state "conditionEnemyShocked = true": BREAKS Cold .*; score \+50%; .*from 1,000 to 1,500 \(\+50%\)/u,
    );
    expect(empty).toMatch(/^In the state "Amulet empty": breaks nothing; .*from 1,217 to 3,000/u);
    expect(askedOf(t)).toEqual([
      ...['', 'config', 'empty'],
      ...['passive', 'config + passive', 'empty + passive'],
    ]);
    const { row } = z.object({ row: RowSchema }).parse(answer.ok ? answer.data : null);
    expect(row.reason === null ? row.inStates?.map(({ score }) => score) : []).toHaveLength(2);
  });

  it('refuses a state that cannot be made, with nothing measured, and more than four of them', async () => {
    const t = bench({ world: world() });
    const asked = { build_id: await t.load(), ...take('Heavy Buffer') };
    const wrong = [{ kind: 'config', option: 'conditionEnemyShoked', value: true }];

    expect(await t.text('try', { ...asked, also_in: [SHOCKED, wrong] })).toMatch(
      /^bad-arguments: The state "conditionEnemyShoked = true" of `also_in` cannot be measured, so nothing else was: /u,
    );
    expect(askedOf(t)).toEqual([]);
    const five = Array.from({ length: 5 }, () => SHOCKED);
    expect(await t.text('try', { ...asked, also_in: five })).toMatch(/^bad-arguments: /u);
  });

  it('refuses the call when the build has no numbers in a state', async () => {
    const t = bench({
      world: {
        ...world(),
        told: (changes) =>
          changes.length === 1 && changes[0]?.kind === 'config'
            ? { refused: { code: 'does-not-fit', message: 'PoB says no' } }
            : {},
      },
    });
    const asked = { build_id: await t.load(), ...take('Heavy Buffer') };

    expect(await t.text('try', { ...asked, also_in: [SHOCKED] })).toMatch(
      /^bad-arguments: The state "conditionEnemyShocked = true" of `also_in` .*: PoB says no/u,
    );
  });
});

describe('rank in other states', () => {
  it('has a state stand before the change is made, and refuses there a change that would undo it', async () => {
    const t = bench({ world: world() });
    const calm = [{ kind: 'config', option: 'conditionEnemyShocked', value: false }];
    const candidates = [take('Blood Rush'), { name: 'calm', changes: calm }];
    const text = await t.text('rank', {
      ...{ build_id: await t.load(), candidates, also_in: [SHOCKED] },
    });

    expect(text).toMatch(
      /calm: .*\n(?: {3}.*\n)*? {3}In the state "conditionEnemyShocked = true": refused, it sets the option conditionEnemyShocked otherwise than this state does/u,
    );
    expect(
      t.requests.flatMap((each) =>
        each.op === 'try' && each.changes.length === 2 ? [each.stateChanges] : [],
      ),
    ).toEqual([1]);
  });

  it('sets back what breaks in one of them, and says so in its first line', async () => {
    const t = bench({ world: world() });
    const candidates = ['Heavy Buffer', 'Blood Rush'].map(take);
    const text = await t.text('rank', {
      ...{ build_id: await t.load(), candidates, also_in: [SHOCKED] },
    });

    expect(text).toMatch(
      /^The best that breaks nothing: passive Blood Rush, score \+[\d.]+%\. passive Heavy Buffer has the higher score \+[\d.]+% and breaks nothing as the build is given, but in the state "conditionEnemyShocked = true" it BREAKS Cold resistance .* to -60\n/u,
    );
    expect(text).toMatch(
      /\n2\. passive Heavy Buffer: score .*\n {3}In the state "conditionEnemyShocked = true": BREAKS Cold resistance/u,
    );
  });

  it('says of a list in which only another state breaks things which one it is', async () => {
    const t = bench({ world: world() });
    const text = await t.text('rank', {
      ...{ build_id: await t.load(), candidates: [take('Heavy Buffer')], also_in: [SHOCKED] },
    });

    expect(text).toMatch(
      /^Every row that has a rank BREAKS something\. .*As the build is given it breaks nothing, in the state "conditionEnemyShocked = true" it BREAKS Cold/u,
    );
  });
});
