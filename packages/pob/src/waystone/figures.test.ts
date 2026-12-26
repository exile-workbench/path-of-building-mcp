// @layer unit. S41 R38, AC61: what a state costs in hits, damage and recovery, and when there is no number to say it.
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import type { MainSkill, Measurement, Outputs, PobValue } from '../engine/protocol.ts';
import { lossesOf, verdictOf } from './figures.ts';

type Numbers = Readonly<Record<string, PobValue>>;

const OUTPUTS: Numbers = {
  TotalNumberOfHits: 4,
  CombinedDPS: 1000,
  EnergyShieldRecharge: 100,
  LifeRegenRecovery: 50,
  Speed: 2,
} as const;

const base = (over: Numbers = {}, skill: Partial<MainSkill> = {}): Measurement => ({
  outputs: new Map(Object.entries({ ...OUTPUTS, ...over })),
  facts: {
    ...corpusState('p2-made-two-sets').facts,
    mainSkill: mainSkill('Fireball', skill),
  },
});
const after = (from: Measurement, over: Numbers): Outputs =>
  new Map([...from.outputs, ...Object.entries(over)]);

describe('the losses of a state', () => {
  it('are shares of the build as it is, a loss above 0 and a gain below it, to one decimal', () => {
    const moved = { TotalNumberOfHits: 2.7, CombinedDPS: 1100, EnergyShieldRecharge: 60 };

    expect(lossesOf(base(), after(base(), moved))).toEqual({
      hitsLostPct: 32.5,
      damageLostPct: -10,
      recoveryLostPct: 40,
    });
  });

  it('take the damage of the minion where the minion deals it', () => {
    const summoner = base({ CombinedDPS: 0, 'Minion.CombinedDPS': 500 }, { minion: 'Wolf' });

    expect(lossesOf(summoner, after(summoner, { 'Minion.CombinedDPS': 400 })).damageLostPct).toBe(
      20,
    );
  });

  it('stay numbers JSON can hold when one end is infinite', () => {
    const immortal = base({ TotalNumberOfHits: Infinity });

    expect(lossesOf(immortal, after(immortal, { TotalNumberOfHits: 9 })).hitsLostPct).toBe(100);
    expect(lossesOf(immortal, immortal.outputs).hitsLostPct).toBe(0);
    expect(lossesOf(base(), immortal.outputs).hitsLostPct).toBe(-100);
  });
});

describe('the verdict on a modifier', () => {
  it('is no effect when nothing of the build moved, only what the enemy sends or how far a cap is', () => {
    const immune = base({
      ...{ ChaosEnemyDamage: 100, ChaosTakenDamage: 100, totalEnemyDamageIn: 400 },
      ...{ TotalEHP: 5000, ColdResistOverCap: 60, MissingFireResist: 10 },
    });
    const sent = {
      ...{ ChaosEnemyDamage: 200, ChaosTakenDamage: 200, totalEnemyDamageIn: 500 },
      ...{ TotalEHP: 6000, ColdResistOverCap: 40, MissingFireResist: 0 },
    };

    expect(verdictOf(immune, after(immune, sent))).toEqual({ kind: 'no-effect' });
  });

  it('is not measured when the build moved in a number that is none of the three', () => {
    expect(verdictOf(base(), after(base(), { Speed: 1.2 }))).toEqual({ kind: 'not-measured' });
  });

  it('is not measured when the build has no damage that could move', () => {
    const idle = base({ CombinedDPS: 0 });

    expect(verdictOf(idle, idle.outputs)).toEqual({ kind: 'not-measured' });
  });
});
