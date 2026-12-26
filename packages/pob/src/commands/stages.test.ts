// @layer unit. S40 R21a, AC9, AC51: stages by plain titles, by a link mark and by the only set of a list, trees of an older game version, single sets by title and id.
import { describe, expect, it } from 'vitest';
import { sets } from '../answers/answers.testkit.ts';
import { spectreSets } from '../answers/golden.testkit.ts';
import { bench, stagedFacts, twoSetsWorld, xmlOf } from './commands.testkit.ts';
import { resolveSets, resolveStage, stageListRows, stageRows, stagesOf } from './stages.ts';

const three = (active: number, config = sets(1, 'Default')) => ({
  trees: sets(active, 'Early', 'Middle', 'Late'),
  items: sets(2, 'Early', 'Middle', 'Late'),
  skills: sets(2, 'Early', 'Middle', 'Late'),
  config,
});

describe('stages', () => {
  it('says that the numbers mix stages and lists them', () => {
    expect(stageRows(three(3))).toEqual([
      'WARNING: the active tree, items, skills and config are no stage of this build, so the numbers mix stages',
      'Stages `change` can switch to with kind `stage`: "Early", "Middle", "Late"',
    ]);
    expect(stageRows(three(2))).toEqual([
      'Active stage: "Middle"',
      'Stages `change` can switch to with kind `stage`: "Early", "Middle", "Late"',
    ]);
    const one = sets(1, 'Anything');
    expect(stageRows({ trees: sets(1, ''), items: one, skills: one, config: one })).toEqual([]);
  });

  it('refuses a title one list does not hold and names the list', () => {
    const lacking = { ...three(2), skills: sets(1, 'Early', 'Middle') };
    expect(resolveStage(lacking, 'Late')).toEqual({
      ok: false,
      error: {
        code: 'unknown-stage',
        message:
          '"Late" is no stage of this build, nothing was changed. It does not stand in the skill sets ("Early", "Middle").',
        hint: 'the stages: "Early", "Middle". The change kind `sets` picks single sets by title',
      },
    });
    const gone = resolveStage(lacking, 'Endgame');
    expect(gone.ok ? '' : gone.error.message).toContain(
      'does not stand in the trees ("Early", "Middle", "Late")',
    );
    expect(resolveStage(lacking, 'early')).toEqual({
      ok: true,
      value: { title: 'Early', ids: { tree: 1, items: 1, skills: 1, config: 1 } },
    });
  });

  it('resolve by plain titles in a build whose trees are of an older game version', async () => {
    // PoB's own window and its own rule see `[0_4] Late` here and find no stage (`TreeTab.lua` GetSpecList).
    const t = bench({ world: twoSetsWorld(stagedFacts()) });
    const id = await t.load();
    for (const title of ['Late', '[0_4] Late']) {
      const text = await t.text('change', { build_id: id, changes: [{ kind: 'stage', title }] });
      expect(text).toContain('made: stage "Late"');
      // The last one loads the saved text once more.
      expect(t.requests.at(-2)).toMatchObject({
        op: 'measure',
        changes: [{ kind: 'stage', tree: 3, items: 3, skills: 3, config: 1 }],
      });
    }
  });

  it('of equal titles say where the build stands and give the ids', () => {
    const one = sets(1, 'Default');
    const rows = stageRows({
      ...{ trees: sets(3, 'Default', 'Default', 'Default'), items: one, skills: one, config: one },
    });
    expect(rows).toEqual([
      'WARNING: 3 of the trees are titled "Default": #1, #2, #3, the active one is #3. The stage "Default" takes #1, `change` with kind `sets` and `tree` "#3" picks one by its id',
      'Active: none of the stages, the build stands on tree #3 "Default", items #1 "Default", skills #1 "Default", config #1 "Default"',
      'Stages `change` can switch to with kind `stage`: "Default"',
    ]);
  });

  it('are found by a link mark, the colour codes of PoB left out', () => {
    const linked = spectreSets(2);
    expect(stagesOf(linked)).toEqual([
      {
        title: 'LvLing lvl 92 Trigger wand {1}',
        ids: { tree: 1, items: 1, skills: 1, config: 1 },
      },
      { title: 'Early lvl 92 +1 Spectre {2}', ids: { tree: 2, items: 2, skills: 2, config: 2 } },
    ]);
    expect(resolveStage(linked, 'early lvl 92 +1 spectre {2}')).toMatchObject({
      value: { ids: { tree: 2, items: 2 } },
    });
  });

  it('of one title take the first set, of one mark the last, as PoB does', () => {
    const twice = { ...three(2), items: sets(1, 'Early', 'Late', 'Late', 'Middle') };
    expect(stagesOf(twice).at(-1)?.ids.items).toBe(2);
    const marks = {
      trees: sets(1, 'A {1,2}', 'B'),
      items: sets(1, 'x {1}', 'y {1}', 'z {2}'),
      skills: sets(1, ''),
      config: sets(1, ''),
    };
    expect(stagesOf(marks).map(({ title, ids }) => [title, ids.items])).toEqual([
      ['A {1}', 2],
      ['A {2}', 3],
    ]);
  });
});

describe('single sets', () => {
  it('are picked by title or id and leave the others as they are', () => {
    expect(resolveSets(three(2), { items: 'late', skills: '#1' })).toEqual({
      ok: true,
      value: { tree: 2, items: 3, skills: 1, config: 1 },
    });
  });

  it('with no such title or two of it are refused with the ids', () => {
    const twice = { ...three(2), items: sets(1, 'Gear', 'Gear', 'Other') };
    expect(resolveSets(twice, { items: 'Gear' })).toMatchObject({
      error: {
        code: 'unknown-stage',
        message: '2 of the item sets of this build are "Gear", nothing was changed.',
        hint: 'name one by its id: #1 "Gear", #2 "Gear"',
      },
    });
    expect(resolveSets(twice, { tree: 'Gear' })).toMatchObject({
      error: { hint: 'the trees: #1 "Early", #2 "Middle", #3 "Late"' },
    });
  });

  it('are listed with their ids, for a build of one stage too', async () => {
    expect(stageListRows(three(2))).toContain('- #2 "Middle", active');
    const t = bench();
    const loaded = await t.run('load', { xml: xmlOf('poe2') });
    expect(loaded.ok && loaded.text).not.toContain('tage');
    const text = await t.text('show', { build_id: await t.load(), part: 'stages' });
    expect(text).toContain('The build has no stages: each list holds one set');
    expect(text).toContain('- #1 "Default", active');
  });
});
