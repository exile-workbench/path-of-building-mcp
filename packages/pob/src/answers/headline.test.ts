// @layer unit
// The headline on the corpus builds: damage by skill and kind, the pool that leads, max hits, the names of the tables, four whole texts.
import { describe, expect, it } from 'vitest';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import {
  CORPUS,
  buildOf,
  corpusState,
  gem,
  group,
  mainSkill,
  namesHeld,
} from './answers.testkit.ts';
import type { CorpusState } from './answers.testkit.ts';
import { basisOf } from './basis.ts';
import { goldenStates, goldenText } from './golden.testkit.ts';
import { headlineOf, headlineText } from './headline.ts';

const textOf = ({ game, outputs, facts, versions }: CorpusState, build = buildOf(game)): string =>
  headlineText({
    basis: basisOf(build, facts, versions),
    numbers: headlineOf(game, outputs, facts),
  });

/** The lines under one title of the text, without their dashes. */
const section = (state: CorpusState, title: string): readonly string[] => {
  const lines = textOf(state).split('\n');
  const from = lines.findIndex((line) => line.startsWith(title)) + 1;
  const to = lines.indexOf('', from);
  return lines.slice(from, to === -1 ? lines.length : to).map((line) => line.replace(/^- /u, ''));
};

const change = (
  state: CorpusState,
  over: {
    readonly facts?: Partial<BuildFacts>;
    readonly outputs?: Readonly<Record<string, PobValue>>;
  },
): CorpusState => ({
  ...state,
  facts: { ...state.facts, ...over.facts },
  outputs: new Map([...state.outputs, ...Object.entries(over.outputs ?? {})]),
});

const NONE_MARKED =
  'Sum over the marked skills per second: not measured: no skill of this build is marked for it';

describe('damage', () => {
  it('names the skill and the kind, an average reads damage of one use', () => {
    const average = change(corpusState('p2-flameblast'), {
      facts: { mainSkill: mainSkill('Flameblast', { showsAverage: true }) },
    });

    expect(section(corpusState('p1-perforate'), 'Damage:')).toEqual([
      'Perforate, everything the skill does per second: 37,515,247',
      'Perforate, hit damage per second: 22,360,547, counted in the line above',
      NONE_MARKED,
    ]);
    expect(section(average, 'Damage:')).toEqual([
      'Flameblast, damage of one use: 2,121,481, not per second',
      'Flameblast, damage over time per second: 35,791,394, not counted in the damage of one use',
      NONE_MARKED,
    ]);
  });

  it('of one use holds both weapons where each use hits with both', () => {
    const facts = { mainSkill: mainSkill('Flameblast', { showsAverage: true }) };
    const outputs = { HitsWithBothWeapons: true, TotalDotDPS: 0 };
    expect(section(change(corpusState('p2-flameblast'), { facts, outputs }), 'Damage:')).toEqual([
      'Flameblast, damage of one use: 4,242,962, not per second, both weapons hit',
      NONE_MARKED,
    ]);
  });

  it('of no skill is not measured, and defence is still answered', () => {
    const state = change(corpusState('p1-vortex'), { facts: { mainSkill: null, skillGroups: [] } });

    expect(section(state, 'Damage:')).toEqual([
      'Damage: not measured: no main skill is set in this build',
      NONE_MARKED,
    ]);
    expect(textOf(state)).not.toContain('Cost of');
    expect(section(state, 'Resistances:')).toHaveLength(4);
  });

  it('of a minion skill is the minion, the 0 of the character beside it', () => {
    const state = change(corpusState('p1-spectre', 'main skill Raise Spectre'), {
      facts: { mainSkill: mainSkill('Raise Spectre', { minion: 'Frostbearer' }) },
    });

    expect(section(state, 'Damage:').slice(0, 3)).toEqual([
      'Raise Spectre by one Frostbearer, everything the skill does per second: 351,723, the build can have 5 of them',
      'Raise Spectre by one Frostbearer, hit damage per second: 351,723, counted in the line above',
      'Raise Spectre by the character itself, everything the skill does per second: 0, PoB counts no damage for it as the build is set up',
    ]);
  });

  it('of a minion whose own skill is an average is no figure per second', () => {
    const state = change(corpusState('p1-spectre', 'main skill Raise Spectre'), {
      facts: { mainSkill: mainSkill('Raise Spectre', { minion: 'Frostbearer' }) },
      outputs: { 'Minion.CombinedDPS': 87_493, 'Minion.CombinedAvg': 87_493 },
    });

    expect(section(state, 'Damage:')[0]).toBe(
      'Raise Spectre by one Frostbearer, damage of one use: 87,493, not per second, the build can have 5 of them',
    );
  });

  it('over time of an average with no hit is told, not called none', () => {
    const state = change(corpusState('p2-flameblast'), {
      facts: { mainSkill: mainSkill('Flameblast', { showsAverage: true }) },
      outputs: { CombinedDPS: 0 },
    });

    expect(section(state, 'Damage:').slice(0, 2)).toEqual([
      'Flameblast, damage of one use: 0, not per second',
      'Flameblast, damage over time per second: 35,791,394, not counted in the damage of one use',
    ]);
  });

  it('of a minion skill with no minion chosen says that PoB counts none', () => {
    expect(section(corpusState('p1-summoner-import'), 'Damage:')).toEqual([
      'Raise Spectre, everything the skill does per second: 0, PoB counts no damage for it as the build is set up',
      NONE_MARKED,
    ]);
  });

  it('summed over marked skills names them with their counts', () => {
    const skillGroups = [
      group([gem('Winter Orb', 5)], 'marked'),
      group([gem('Frostblink')], 'marked'),
      { ...group([gem('Shield Charge')], 'marked'), enabled: false },
      group([gem('Immortal Call')]),
    ];
    const state = change(corpusState('p1-ci-winter-orb'), { facts: { skillGroups } });

    expect(section(state, 'Damage:').at(-1)).toBe(
      'Sum over the marked skills per second: 117,709,160, counted in it: Winter Orb x5 + Frostblink, xN is the count set on the gem in the build',
    );
  });

  it('with a culling or reservation multiplier names each beside the figure', () => {
    // PoB's own arithmetic: base 1000, culling 100 / (100 - 10), reservation 100 / (100 - 20).
    const [base, culling, reservation] = [1000, 100 / 90, 100 / 80];
    const outputs = {
      TotalDPS: base,
      CullingDPS: base * (culling - 1),
      ReservationDpsMultiplier: reservation,
      CombinedDPS: base * culling * reservation,
    };
    const state = corpusState('p1-vortex');

    expect(section(change(state, { outputs }), 'Damage:')[0]).toBe(
      "Vortex, everything the skill does per second: 1,389, multiplied by 1.11 for culling, multiplied by 1.25 for the enemy's reserved life",
    );
    expect(section(state, 'Damage:')[0]).toBe(
      'Vortex, everything the skill does per second: 975,100',
    );
  });
});

describe('the pool', () => {
  it.each([
    [
      'PoE1, energy shield',
      'p1-ci-winter-orb',
      undefined,
      'energy shield',
      '11,051',
      'Energy shield: 11,050, loses 409 per second, leech and recharge not counted',
    ],
    [
      'PoE1, the mods case',
      'p1-vortex',
      'mods immunity',
      'energy shield',
      '1,612',
      'Energy shield: 1,611',
    ],
    [
      'PoE2, mana',
      'p2-flameblast',
      undefined,
      'mana',
      '9,033',
      'Mana: 9,032, takes 100% of the damage before life',
    ],
  ])('leads with what the character lives on when life is 1: %s', (...given) => {
    const [, id, caseId, words, whole, row] = given;
    const pool = section(corpusState(id, caseId), 'Pool:');

    expect(pool.slice(0, 2)).toEqual([
      `Lives mostly on ${words}. Whole pool against physical damage: ${whole}`,
      row,
    ]);
    expect(pool).toContain('Life: 1, fixed at 1 by Chaos Inoculation');
  });

  it('leads with what the character lives on when life is 1', () => {
    const state = change(corpusState('p2-flameblast'), {
      // The same build on energy shield: PoE2's corpus holds none.
      outputs: {
        sharedMindOverMatter: 0,
        EnergyShield: 8000,
        EnergyShieldRecoveryCap: 8000,
        PhysicalManaEffectiveLife: 1,
        PhysicalTotalPool: 8001,
      },
    });

    expect(section(state, 'Pool:').slice(0, 4)).toEqual([
      'Lives mostly on energy shield. Whole pool against physical damage: 8,001',
      'Energy shield: 8,000',
      'Life: 1, fixed at 1 by Chaos Inoculation',
      'Mana: 9,032, takes no part of a hit',
    ]);
  });

  it('of a life build leads with life and tells the pool that chaos goes past', () => {
    expect(section(corpusState('p1-vortex'), 'Pool:').slice(0, 5)).toEqual([
      'Lives mostly on life. Whole pool against physical damage: 8,339',
      'Whole pool against chaos damage: 6,728',
      'Life: 6,728',
      'Energy shield: 1,611',
      'Mana: 1,391, only 167 of it is unreserved, takes no part of a hit',
    ]);
  });

  it('shares a hit with mana for every type and for one type', () => {
    const outputs = { sharedMindOverMatter: 40, LightningMindOverMatter: 50 };

    expect(section(change(corpusState('p1-vortex'), { outputs }), 'Pool:')).toContain(
      'Mana: 1,391, only 167 of it is unreserved, takes 40% of the damage before life, takes 90% of lightning damage before life',
    );
  });

  it('with nearly no life left unreserved does not lead with life', () => {
    const outputs = {
      LifeUnreserved: 1,
      LifeRecoverable: 1,
      PhysicalManaEffectiveLife: 1,
      PhysicalTotalPool: 1612,
    };
    const pool = section(change(corpusState('p1-vortex'), { outputs }), 'Pool:');

    expect(pool[0]).toBe(
      'Lives mostly on energy shield. Whole pool against physical damage: 1,612',
    );
    expect(pool).toContain('Life: 6,728, only 1 of it is unreserved');
  });

  it('below nothing left says so', () => {
    expect(section(corpusState('p1-cospri-coc'), 'Pool:')).toContain(
      'Mana: 874, none of it is unreserved, takes no part of a hit',
    );
  });

  it('of a level 1 character is small and whole', () => {
    expect(section(corpusState('p1-dual-savior'), 'Pool:')[0]).toBe(
      'Lives mostly on life. Whole pool against physical damage: 92',
    );
  });

  it('that empties by itself says how fast', () => {
    expect(section(corpusState('p1-ci-winter-orb'), 'Pool:')[1]).toBe(
      'Energy shield: 11,050, loses 409 per second, leech and recharge not counted',
    );
  });

  it('PoB did not compute has no word on what leads', () => {
    const state = change(corpusState('p1-vortex'), { outputs: { PhysicalTotalPool: Number.NaN } });

    expect(section(state, 'Pool:')[0]).toBe(
      'Whole pool against physical damage: not computed here',
    );
  });

  it('puts the ward of PoE1 beside the whole pool', () => {
    const ward = change(corpusState('p1-vortex'), { outputs: { Ward: 900 } });

    expect(section(ward, 'Pool:')).toContain('Ward: 900, not in the whole pool');
  });
});

describe('the biggest hits', () => {
  it('stand lowest first and an immunity reads immune', () => {
    expect(section(corpusState('p2-flameblast'), 'Biggest single hit')).toEqual([
      'Biggest physical hit survived: 9,132',
      'Biggest lightning hit survived: 15,847',
      'Biggest fire hit survived: 26,568',
      'Biggest cold hit survived: 32,261',
      'Biggest chaos hit survived: infinite, immune',
    ]);
  });

  it('that PoB gives as minus infinite or not at all lead, in words', () => {
    const state = change(corpusState('p1-vortex'), {
      outputs: { ColdMaximumHitTaken: -Infinity, FireMaximumHitTaken: Number.NaN },
    });

    expect(section(state, 'Biggest single hit').slice(0, 2)).toEqual([
      'Biggest fire hit survived: not computed here',
      'Biggest cold hit survived: minus infinite',
    ]);
  });

  it('say what they count beyond the whole pool, and nothing when that is all', () => {
    const counted =
      'Counted in them beyond the whole pool (ward, an aegis, a guard skill, an ally or life loss held back): physical and fire and cold and lightning 6,517 against 5,064, chaos 6,414 against 4,961';

    expect(section(corpusState('p1-perforate'), 'Biggest single hit').at(-1)).toBe(counted);
    expect(textOf(corpusState('p1-vortex'))).not.toContain('Counted in them');
  });

  it('carry a warning while a guard skill is counted in them', () => {
    const guard = 'The hits survived count a guard skill as up, without it they are smaller';

    expect(section(corpusState('p1-summoner-import'), 'Warnings:')).toContain(guard);
    expect(textOf(corpusState('p1-vortex'))).not.toContain(guard);
  });
});

describe('the warnings', () => {
  it('stand before every number of the build', () => {
    const state = corpusState('p1-cospri-coc');
    const lines = textOf(state).split('\n');

    expect(section(state, 'Warnings:')).toEqual(state.facts.warnings);
    expect(lines.indexOf('Warnings:')).toBeLessThan(lines.indexOf('Damage:'));
  });

  it('count the passives this PoB does not know', () => {
    const { passives } = corpusState('p1-vortex').facts;
    const state = change(corpusState('p1-vortex'), {
      facts: { passives: { ...passives, unknown: [1, 2, 3] } },
    });

    expect(section(state, 'Warnings:')).toEqual([
      '3 passives of the build are unknown to this PoB and give nothing here',
    ]);
    expect(textOf(corpusState('p1-vortex'))).toContain('Warnings: PoB gives none');
  });
});

describe('the cost', () => {
  it('of a triggered skill is no bill the player cannot pay', () => {
    const base = corpusState('p1-cospri-coc');
    const trigger = { by: 'Cast On Critical Strike', counted: 'triggered', note: null } as const;
    const state = change(base, { facts: { mainSkill: mainSkill('Ice Spear', { trigger }) } });

    expect(section(state, 'Cost of Ice Spear').slice(0, 2)).toEqual([
      'Mana cost of one use: 53, what PoB counts for each trigger, beside -363 unreserved mana',
      expect.stringMatching(/^Mana cost per second: [\d,.]+, at the rate of the trigger, beside /u),
    ]);
    expect(textOf(state)).toContain(
      'Cost of Ice Spear, which is triggered: a cost above what is left does not prove that it cannot fire:',
    );
    expect(textOf(state)).not.toContain('to pay it');
    expect(textOf(base)).toContain('against -363 unreserved mana to pay it');
  });

  it('stands against what is left to pay it, in every resource it takes', () => {
    expect(section(corpusState('p1-summoner-import'), 'Cost of Raise Spectre:')).toEqual([
      'Mana cost of one use: 116, against 108 unreserved mana to pay it',
      'Mana cost per second: 118.73, against 37.5 mana regenerated per second',
      'Life cost of one use: 21, against 4,695 unreserved life to pay it',
      'Life cost per second: 21.49, against 178.4 life regenerated per second',
    ]);
  });

  it('of nothing and one PoB did not compute read differently', () => {
    expect(section(corpusState('p1-rf-stages'), 'Cost of Default Attack:')).toEqual([
      'Cost: nothing',
    ]);
    expect(section(corpusState('p1-dual-savior'), 'Cost of Double Strike:')).toEqual([
      'Cost: not computed here',
    ]);
  });
});

describe('the tables', () => {
  /** Remembers every name that is read. */
  class ReadNames extends Map<string, PobValue> {
    readonly names = new Set<string>();
    override get(name: string): PobValue | undefined {
      this.names.add(name);
      return super.get(name);
    }
    override has(name: string): boolean {
      this.names.add(name);
      return super.has(name);
    }
  }

  const SPECTRE = corpusState('p1-spectre', 'main skill Raise Spectre');
  const minion = change(SPECTRE, {
    facts: { mainSkill: mainSkill('Raise Spectre', { minion: 'Frostbearer' }) },
  });

  it.each(['poe1', 'poe2'] as const)('name only outputs a %s corpus build holds', (game) => {
    const states = [
      ...CORPUS[game].map((id) => corpusState(id)),
      ...(game === 'poe1' ? [minion] : []),
    ];
    const read = states.flatMap(({ outputs, facts }) => {
      const spied = new ReadNames(outputs);
      const marked = [group([gem('any')], 'marked')];
      headlineOf(game, spied, { ...facts, skillGroups: marked });
      return [...spied.names];
    });
    const held = namesHeld(states);

    expect(new Set(read).size).toBeGreaterThan(50);
    expect([...new Set(read)].filter((name) => !held.has(name))).toEqual([]);
  });

  it.each([
    [
      'p1-vortex',
      { MeleeEvadeChance: 0, ProjectileEvadeChance: 95 },
      '0%, 0% against melee attacks, 95% against projectile attacks',
    ],
    [
      'p2-made-two-sets',
      { ProjectileEvadeChance: 40 },
      '16%, 16% against melee attacks, 40% against projectile attacks, 16% against spells, 16% against spell projectiles',
    ],
  ])('give the chance to evade by kind of hit when the kinds differ: %s', (id, kinds, chance) => {
    const state = corpusState(id);
    const apart = change(state, { outputs: { EvadeChance: 97, ...kinds } });
    const evade = (of: CorpusState): readonly string[] =>
      section(of, 'Avoidance').filter((line) => line.includes('Chance to evade'));

    expect(evade(apart)).toEqual([`Chance to evade: ${chance}`]);
    expect(evade(state)).toEqual([`Chance to evade: ${id === 'p1-vortex' ? '13%' : '16%'}`]);
  });

  it('of PoE2 show spirit and deflection at 0 too, and nothing only PoE1 has', () => {
    const text = textOf(corpusState('p2-flameblast'));

    expect(text).toContain('Chance to deflect: 0%');
    expect(text).toContain('Spirit: 50');
    expect(text).not.toMatch(/suppression|dodge/iu);
    expect(textOf(corpusState('p1-vortex'))).not.toMatch(/spirit|deflect/iu);
  });

  it('credit a resistance over its cap with nothing', () => {
    expect(section(corpusState('p1-ci-winter-orb'), 'Resistances:')).toEqual([
      'Fire resistance: 80%, 45 points above the cap give nothing',
      'Cold resistance: 75%, 26 points above the cap give nothing',
      'Lightning resistance: 80%, 54 points above the cap give nothing',
      'Chaos resistance: -35%, does not matter, immune by Chaos Inoculation',
    ]);
  });
});

describe('the whole text', () => {
  it.each(Object.entries(goldenStates()))('of %s is its golden file', (id, state) => {
    expect(`${textOf(state, state.build)}\n`).toBe(goldenText(id));
  });
});
