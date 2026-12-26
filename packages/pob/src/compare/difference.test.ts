// @layer unit
// S41 R13, R14: which figures of a change are losses, in which order, and what is left out because it says nothing of the build.
import { describe, expect, it } from 'vitest';
import { corpusState, CORPUS } from '../answers/answers.testkit.ts';
import { headlineOf } from '../answers/headline.ts';
import { backFrom, triedCase, triedFrom } from './compare.testkit.ts';
import { figuresOf, isShown, lossesOf } from './difference.ts';
import type { Tried } from './breaks.ts';

const outputLosses = (game: 'poe1' | 'poe2', tried: Tried): readonly string[] =>
  lossesOf(game, tried)
    .losses.filter(({ kind }) => kind === 'output')
    .map(({ what }) => what);

const namesOf = (game: 'poe1' | 'poe2', tried: Tried): readonly string[] =>
  figuresOf(game, tried).map(({ name, direction }) => `${direction} ${name}`);

describe('the figures of a change', () => {
  it('know the place of every figure of a headline', () => {
    const states = [...CORPUS.poe1, ...CORPUS.poe2].map((id) => corpusState(id));
    const unknown = states.flatMap(({ game, outputs, facts }) =>
      headlineOf(game, outputs, facts)
        .sections.flatMap(({ rows }) => rows)
        .map(({ name }) => name)
        .filter((name) => !isShown(name)),
    );
    expect(states).toHaveLength(11);
    expect(unknown).toEqual([]);
  });

  it('stand in the order of SC4: damage, pools, hits, resistances, avoidance, recovery, cost', () => {
    expect(namesOf('poe1', triedCase('p1-ci-winter-orb', 'empty Ring 1'))).toEqual([
      'worse CombinedDPS',
      'worse TotalDPS',
      'worse PhysicalTotalPool',
      'worse EnergyShield',
      'worse Mana',
      'worse TotalEHP',
      'worse PhysicalMaximumHitTaken',
      'worse ColdMaximumHitTaken',
      'worse LightningMaximumHitTaken',
      'worse FireMaximumHitTaken',
      'worse EffectiveSpellBlockChance',
      'worse ManaRegenRecovery',
      'worse EnergyShieldRegenRecovery',
      'worse EnergyShieldLeechGainRate',
      'better ManaPerSecondCost',
      'worse ManaUnreserved',
    ]);
  });

  it('take both ends from PoB, before any rounding', () => {
    const { moved } = lossesOf('poe2', triedCase('p2-flameblast', 'remove Searing Heat'));
    expect(moved[1]).toEqual({
      name: 'IgniteDamage',
      from: { kind: 'computed', value: 216_917_539.3939394 },
      to: { kind: 'computed', value: 230_912_219.3548387 },
    });
    expect(moved.map(({ name }) => name)).toEqual([
      'CombinedAvg',
      'IgniteDamage',
      'IgniteDuration',
      'IgniteRollAverage',
      'IgniteStackPotential',
      'IgniteStackPotentialPercent',
      'WithIgniteDPS',
    ]);
  });

  it('leave a change that moved nothing with nothing', () => {
    const { losses, moved } = lossesOf('poe1', triedCase('p1-vortex', 'boss Uber, then Pinnacle'));
    expect({ losses, moved }).toEqual({ losses: [], moved: [] });
  });
});

describe('the losses', () => {
  it('count the damage over time of a build that lives on it', () => {
    const tried = triedCase('p1-toxic-rain', 'remove Growth and Decay');
    expect(outputLosses('poe1', tried)).toEqual([
      'Toxic Rain, everything the skill does per second',
      'Life regenerated per second',
    ]);
  });

  it('are the minion’s, never the own hit beside it', () => {
    const base = corpusState('p1-spectre', 'main skill Raise Spectre');
    const { mainSkill } = base.facts;
    const facts = {
      ...base.facts,
      mainSkill: mainSkill === null ? null : { ...mainSkill, minion: 'Spectre' },
    };
    const outputs = new Map(base.outputs).set('CombinedDPS', 10).set('Minion.CombinedDPS', 400_000);
    const after = new Map(outputs).set('CombinedDPS', 1).set('Minion.CombinedDPS', 300_000);
    const tried = triedFrom({ ...base, facts, outputs }, { ...base, facts, outputs: after });
    expect(outputLosses('poe1', tried)).toEqual([
      'Raise Spectre by one Spectre, everything the skill does per second',
    ]);
  });

  it('hold no life of 1 and no chaos resistance under Chaos Inoculation', () => {
    const tried = triedCase('p1-spectre', 'stage Bonemeld');
    expect(tried.after.outputs.get('Life')).toBe(1);
    const said = lossesOf('poe1', tried).losses.map(({ what }) => what);
    expect(
      said.filter((what) => /^(?:Life|Unreserved life|Chaos resistance)\b/.test(what)),
    ).toEqual(['Life regenerated per second']);
  });

  it('name mana where it is the pool', () => {
    const { losses } = lossesOf('poe2', triedCase('p2-flameblast', 'remove Raw Mana'));
    expect(losses.find(({ what }) => what === 'Mana')).toMatchObject({
      from: { value: 9032 },
      to: { value: 5488 },
    });
    expect(losses.map(({ what }) => what)).not.toContain('Unreserved mana');
  });

  it('never join the figures of two skills', () => {
    const tried = triedCase('p2-flameblast', 'main skill Fireball');
    expect(outputLosses('poe2', tried)[0]).toBe(
      'Flameblast, everything the skill does per second, now Fireball, everything the skill does per second, two figures that do not compare',
    );
  });

  it('take a cost that grew as a loss, with the skill that pays it', () => {
    const tried = backFrom('p1-summoner-import', 'empty Weapon 1');
    expect(outputLosses('poe1', tried)).toContain('Mana cost of one use, Raise Spectre');
  });

  it('take a max hit that became finite as a break, and the way back as no loss', () => {
    const lost = lossesOf('poe1', backFrom('p1-vortex', 'mods immunity')).losses;
    const won = lossesOf('poe1', triedCase('p1-vortex', 'mods immunity')).losses;
    expect(lost[0]).toMatchObject({
      breaks: true,
      kind: 'immunity',
      what: 'Immunity to chaos damage, biggest hit survived',
      from: { kind: 'infinite' },
    });
    expect(lost.filter(({ what }) => what.includes('chaos hit'))).toEqual([]);
    expect(won.filter(({ what }) => what.includes('chaos'))).toEqual([]);
  });
});
