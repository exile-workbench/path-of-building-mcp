// @layer unit. Asked outputs by name, unknown ones beside them, the figures of the game, the sum over skills.
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, mainSkill } from '../answers/answers.testkit.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { numberText } from '../answers/value.ts';
import type { PobValue } from '../engine/protocol.ts';
import { bench, twoSetsWorld } from './commands.testkit.ts';
import type { World } from './commands.testkit.ts';

const world = (moved: Readonly<Record<string, PobValue>> = {}): World => ({
  ...twoSetsWorld(),
  moved: () => moved,
});

const ask = async (args: Readonly<Record<string, unknown>>, of: World = world()) => {
  const t = bench({ world: of });
  return t.text('stats', { build_id: await t.load(), ...args });
};

const life = (): number => {
  const value = corpusState('p2-made-two-sets').outputs.get('Life');
  return typeof value === 'number' ? value : Number.NaN;
};

describe('stats', () => {
  it('without names is the headline, its figures first and its basis under them', async () => {
    const text = await ask({});
    expect(text).toMatch(/^Warnings:\n(?:- .*\n)+\nDamage:\n- .*: [\d,]+/u);
    expect(text.indexOf('What these numbers stand on:')).toBeGreaterThan(
      text.indexOf('Resistances:'),
    );
    expect(text).toContain('Lightning Arrow, everything the skill does per second: ');
    expect(text).toContain('Resistances:');
  });
});

describe('stats by name', () => {
  it('says what PoB does not compute and answers the others', async () => {
    const text = await ask({ names: ['Life', 'life', 'TotalEPH', 'ChaosMaximumHitTaken'] });
    expect(text).toContain(`- Life, Life: ${numberText(life())}`);
    expect(text).toMatch(/- PoB does not compute life here\. The closest names: Life, /u);
    expect(text).toMatch(/- PoB does not compute TotalEPH here\. The closest names: .*TotalEHP/u);
    expect(text).toContain('- ChaosMaximumHitTaken, ');
    expect(text).toContain('What these numbers stand on:');
    expect(text).toContain('Main skill: Lightning Arrow');
  });

  it('finds every number of the Squire, looks for a wrong name among his, and has one name for his damage by type', async () => {
    const his = {
      hisOutputs: new Map([
        ['Squire.FireEffMult', 0.69],
        ['Squire.MainHand.FireHitAverage', 681],
        ['Squire.MainHand.FireEffMult', 0.69],
        ['Squire.EnemyFireResist', 31],
        ['Squire.EnemyFireResistAfterPenetration', 11],
      ]),
    };
    const names = ['Squire.FireEffMult', 'Squire.FireEfMult', 'Squire.DamageByType'];
    const text = await ask({ names }, { ...world(), his });
    expect(text).toContain(
      '- Squire.FireEffMult: 0.69\n- PoB does not compute Squire.FireEfMult here. The closest names: Squire.FireEffMult',
    );
    expect(text).toContain(
      '- Squire.MainHand.FireHitAverage: 681\n- Squire.MainHand.FireEffMult: 0.69\n- Squire.EnemyFireResist: 31\n- Squire.EnemyFireResistAfterPenetration: 11',
    );
  });

  it('does not know the damage of a Squire the build has not', async () => {
    expect(await ask({ names: ['Squire.DamageByType'] })).toContain(
      'PoB does not compute Squire.DamageByType here',
    );
  });

  it('says of the rate that both weapons are in it where each use hits with both', async () => {
    const both = {
      ...{ HitsWithBothWeapons: true, TotalDotDPS: 0 },
      ...{ CombinedDPS: 100, AverageDamage: 100, TotalDPS: 216 },
    };
    const text = await ask(
      { names: ['CombinedDPS', 'AverageDamage', 'TotalDPS'] },
      {
        ...world(both),
        ...twoSetsWorld({
          mainSkill: mainSkill('Sunder', { showsAverage: true }),
        }),
        moved: () => both,
      },
    );
    expect(text).toContain(
      [
        '- CombinedDPS, Sunder, damage of one use: 200, not per second, both weapons hit',
        '- AverageDamage, Sunder, hits of one weapon alone, the mean of the two: one use deals both: 100',
        '- TotalDPS, Sunder, hit damage per second, the damage of one use with both weapons times the uses per second, PoB itself shows this skill as damage of one use and hides this figure: 216',
      ].join('\n'),
    );
  });

  it('prints the five kinds of a value in words', async () => {
    const odd = world({ A: Infinity, B: -Infinity, C: Number.NaN, D: false, E: 0 });
    const text = await ask({ names: ['A', 'B', 'C', 'D', 'E'] }, odd);
    expect(text).toContain(
      '- A: infinite\n- B: minus infinite\n- C: not computed here\n- D: no\n- E: 0',
    );
  });

  it('names the skill and the kind of a damage figure the headline leaves out', async () => {
    const flame = corpusState('p2-flameblast');
    const average = {
      ...world(),
      state: {
        ...flame,
        facts: { ...flame.facts, mainSkill: mainSkill('Flameblast', { showsAverage: true }) },
      },
    };
    const text = await ask({ names: ['TotalDPS', 'IgniteDPS', 'CombinedDPS'] }, average);
    expect(text).toMatch(
      /- TotalDPS, Flameblast, hit damage per second, PoB itself shows this skill as damage of one use and hides this figure: 2,325,143/u,
    );
    expect(text).toContain('- IgniteDPS, of Flameblast: 35,791,394');
    expect(text).toContain('- CombinedDPS, Flameblast, damage of one use: 2,121,481');
  });

  it('with 200 unknown names stays in its size and says how many are left', async () => {
    const names = Array.from({ length: 200 }, (_, at) => `NoSuchOutput${String(at)}`);
    const text = await ask({ names });
    expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(text).toMatch(/PoB does not compute NoSuchOutput0 here/u);
    expect(text).toMatch(
      /rows left out: \d+ of \d+\. To see them: fewer `names` in one call\n\nWhat these numbers stand on:\n[\s\S]*Enemy: level/u,
    );
    expect(text).toContain('The closest names were not searched, ask fewer in one call');
    expect(await ask({ names: [...names, 'one more'] })).toMatch(/^bad-arguments: .*names/u);
  });
});

describe('game values', () => {
  it('match or the difference, with the known part that equals it', async () => {
    const parts = world({ CombinedDPS: 1000.4, TotalDotDPS: 200.2, FireResist: 75 });
    const text = await ask(
      {
        game_values: { CombinedDPS: 800, FireResist: 75, Life: Math.round(life()) - 100 },
      },
      parts,
    );
    expect(text).toMatch(
      /- CombinedDPS: the game 800, PoB 1,000: PoB is higher by 200\.4, 25\.05%/u,
    );
    expect(text).toContain('The difference is as big as TotalDotDPS (200.2)');
    expect(text).toContain('- FireResist: the game 75, PoB 75: match');
    expect(text).toMatch(/- Life: the game .*PoB is higher by 100.*No known part/u);
  });

  it('match within one step of the last digit the game shows', async () => {
    const near = world({ A: 12.349, B: 12.349, C: 12.349 });
    const text = await ask({ game_values: { A: 12.3, B: 12.35, C: 12.2 } }, near);
    expect(text).toContain('- A: the game 12.3, PoB 12.35: match');
    expect(text).toContain('- B: the game 12.35, PoB 12.35: match');
    expect(text).toContain('- C: the game 12.2, PoB 12.35: PoB is higher by 0.15');
  });

  it('PoB has no output for, or no finite number, are not compared', async () => {
    const text = await ask({ game_values: { Lyfe: 1639, Immune: 1 } }, world({ Immune: Infinity }));
    expect(text).toMatch(
      /- Lyfe: the game 1,639, not compared: PoB does not compute Lyfe here\. The closest names: Life/u,
    );
    expect(text).toContain(
      "- Immune: the game 1, not compared: PoB's value is infinite, no finite number",
    );
  });
});

describe('the sum over skills', () => {
  it('says that no skill is included', async () => {
    const text = await ask({ names: ['FullDPS'] });
    expect(text).toContain(
      '- FullDPS, Sum over the marked skills per second: not measured: no skill of this build is marked for it',
    );
    const marked = twoSetsWorld({ skillGroups: [group([gem('Lightning Arrow')], 'marked')] });
    expect(
      await ask({ names: ['FullDPS'] }, { ...marked, moved: () => ({ FullDPS: 1204 }) }),
    ).toContain('Sum over the marked skills per second: 1,204, counted in it: Lightning Arrow');
  });

  it('compared with the game says the same, not 0', async () => {
    expect(await ask({ game_values: { FullDPS: 500 } })).toContain(
      '- FullDPS: the game 500, not compared: no skill of this build is marked for it',
    );
  });
});
