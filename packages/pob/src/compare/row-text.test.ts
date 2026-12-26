// @layer unit
// S41 AC7: a row as the lines a model reads. Every number is a pair of the corpus.
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { RowSchema } from '../measure/row.ts';
import type { MeasuredRow, UnmeasuredRow } from '../measure/row.ts';
import type { Tried } from './breaks.ts';
import { backFrom, triedCase, worn } from './compare.testkit.ts';
import { lossesOf } from './difference.ts';
import { rowLines } from './row-text.ts';
import { whyOf } from './why-zero.ts';

const rowOf = (game: Game, name: string, tried: Tried): MeasuredRow => ({
  ...{ name, changes: [], marks: [], status: 'measured', reason: null, score: null, columns: [] },
  ...{ path: null, points: null, pointsSpare: null },
  ...lossesOf(game, tried),
  ...whyOf(game, tried),
});

describe('a row as text', () => {
  it('losses stand before gains, each with both ends', () => {
    const lines = rowLines(
      rowOf('poe2', 'another ring', triedCase('p2-made-two-sets', 'equip a ring')),
    );
    expect(lines.slice(0, -1)).toEqual([
      'another ring: measured',
      'Breaks:',
      '- Cold resistance, its cap is 75: from 5% to -20%, -25 points',
      '- Lightning resistance, its cap is 75: from -20% to -50%, -30 points',
      'Worse:',
      '- Effective hit pool: from 1,890 to 1,707, -182.87 (-9.67%)',
      '- Biggest lightning hit survived: from 1,366 to 1,100, -266 (-19.47%)',
      '- Biggest cold hit survived: from 1,672 to 1,375, -297 (-17.76%)',
      'Better:',
      '- Whole pool against physical damage: from 1,639 to 1,650, +11 (+0.67%)',
      '- Whole pool against chaos damage: from 1,639 to 1,650, +11 (+0.67%)',
      '- Life: from 1,639 to 1,650, +11 (+0.67%)',
      '- Biggest physical hit survived: from 1,639 to 1,650, +11 (+0.67%)',
      '- Biggest fire hit survived: from 1,639 to 1,650, +11 (+0.67%)',
      '- Biggest chaos hit survived: from 1,821 to 1,833, +12 (+0.66%)',
    ]);
    expect(lines.at(-1)).toMatch(
      /^Other outputs that moved, 52: AilmentThreshold, ChaosDotEHP, .*, totalTakenHit$/,
    );
  });

  it('a clean gain says that nothing breaks', () => {
    const tried = backFrom('p1-vortex', 'remove Fangs of the Viper');
    expect(rowLines(rowOf('poe1', 'Fangs of the Viper', tried))).toEqual([
      'Fangs of the Viper: measured',
      'Breaks: nothing that PoB checks',
      'Better:',
      '- Vortex, everything the skill does per second: from 944,981 to 975,100, +30,118 (+3.19%)',
      '- Evasion rating: from 1,699 to 1,745, +46 (+2.71%)',
      '- Life regenerated per second: from 688.2 to 724.5, +36.3 (+5.27%)',
      '- Movement speed, times the normal: from 1.84 to 1.89, +0.05 (+2.72%)',
      'Other outputs that moved, 25: Accuracy, ColdDot, Dex, Duration, DurationMod, IgniteDPS, IgniteDamage, IgniteFireMax, IgniteFireMin, IgniteTotalMax, IgniteTotalMin, LifeRegen, LifeRegenPercent, LowestAttribute, LowestOfArmourAndEvasion, MeleeEvasion, MovementSpeedMod, ProjectileEvasion, TotalAttr, TotalDot, TotalDotCalcSection, TotalDotDPS, TotalDotInstance, WithDotDPS, WithIgniteDPS',
    ]);
  });

  it('a zero has its reason and neither losses nor gains', () => {
    const tried = triedCase('p2-made-two-sets', 'empty Charm 1', {
      touched: [{ kind: 'slot', slot: 'Charm 1' }],
    });
    const charm = worn('Charm 1', [], { name: '', base: 'Ruby Charm', use: 'switched-off' });
    const base = { ...tried.base, facts: { ...tried.base.facts, items: [charm] } };
    expect(rowLines(rowOf('poe2', 'no charm', { ...tried, base }))).toEqual([
      'no charm: measured',
      'No number of the build moved. Ruby Charm in Charm 1 gives nothing, it is switched off',
    ]);
  });

  it('a row that moved only other outputs names them and is no zero', () => {
    const tried = triedCase('p2-flameblast', 'remove Searing Heat');
    expect(rowLines(rowOf('poe2', 'without Searing Heat', tried))).toEqual([
      'without Searing Heat: measured',
      'Breaks: nothing that PoB checks',
      'No shown figure moved. It is no zero, other outputs moved, 7: CombinedAvg, IgniteDamage, IgniteDuration, IgniteRollAverage, IgniteStackPotential, IgniteStackPotentialPercent, WithIgniteDPS',
    ]);
  });

  it('names what a row leaves out of its losses and gains', () => {
    const tried = triedCase('p1-vortex', 'mods immunity');
    const rest = rowLines(rowOf('poe1', 'immune', tried)).find((line) => line.startsWith('Other'));
    expect(rest).toMatch(/\bLife\b.*\bLifeUnreserved\b/);
  });

  it('a row PoB has no model for is never a plain measured one', () => {
    const row = rowOf('poe1', 'ring', triedCase('p1-vortex', 'mods a line PoB cannot read'));
    const notRead = ['New Ring: A nonsense line'];
    const lines = rowLines({ ...row, notRead, status: 'not-modelled', score: null });
    expect(lines.slice(0, 3)).toEqual([
      'ring: not modelled, it has no rank',
      'PoB counts this without:',
      '- New Ring: A nonsense line',
    ]);
  });

  it('a row PoB has no model for keeps the figures PoB has', () => {
    const row = rowOf('poe2', 'ring', triedCase('p2-made-two-sets', 'equip a ring'));
    const notRead = ['New Ring: A nonsense line'];
    const lines = rowLines({ ...row, notRead, status: 'not-modelled', score: null });
    expect(lines.slice(3)).toEqual(rowLines(row).slice(1));
    expect(lines).toContain('- Life: from 1,639 to 1,650, +11 (+0.67%)');
  });

  it('holds the path, the lack of an item, the marks and what it was measured with', () => {
    const row = rowOf('poe1', 'Blur', triedCase('p1-vortex', 'boss Uber, then Pinnacle'));
    const lines = rowLines({
      ...row,
      wearable: { ok: false, missing: [{ what: 'dex', need: 130, have: 100 }] },
      path: [
        { id: 1, name: 'Dexterity' },
        { id: 2, name: 'Blur' },
      ],
      points: 2,
      pointsSpare: -1,
      marks: ['anoint known in 0_5'],
      assumed: ['an attribute passive took Dexterity'],
    });
    expect(lines.slice(1)).toEqual([
      'Cannot be worn now: Dexterity 130 needed, 100 there',
      'No output moved. The same as now: nothing was changed',
      'Measured with:',
      '- an attribute passive took Dexterity',
      'Passives taken, 2 points: Dexterity, Blur. 1 more than the character has',
      'Marks: anoint known in 0_5',
    ]);
  });

  it('a row that was not measured has its reason and no number', () => {
    const none = {
      path: null,
      points: null,
      pointsSpare: null,
      wearable: null,
      zero: null,
    } as const;
    const empty = {
      columns: [],
      losses: [],
      gains: [],
      moved: [],
      carried: [],
      leftBehind: [],
    } as const;
    const row: UnmeasuredRow = {
      ...{ name: 'Ring 3', changes: [], marks: [], score: null },
      status: 'refused',
      ...none,
      ...empty,
      ...{ notRead: [], assumed: [] },
      reason: { code: 'does-not-fit', message: 'the slot needs its passive', hint: 'Take Ring 2' },
    };
    expect(rowLines(row)).toEqual([
      'Ring 3: refused, the slot needs its passive (does-not-fit). Take Ring 2',
    ]);
  });

  it('is made of a row its strict schema takes', () => {
    const row = rowOf('poe1', 'immune', triedCase('p1-vortex', 'mods immunity'));
    expect(RowSchema.safeParse(row).success).toBe(true);
  });
});
