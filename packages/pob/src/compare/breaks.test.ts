// @layer unit
// S41 AC6, AC32, AC52: what a change breaks, on pairs the corpus recorded; the table of each game against PoB's source and the corpus.
import { bundleReader } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { CORPUS, corpusState } from '../answers/answers.testkit.ts';
import { valueText } from '../answers/value.ts';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import { poe1Breaks } from './breaks-poe1.ts';
import { poe2Breaks } from './breaks-poe2.ts';
import { chosenSkill } from './breaks.ts';
import type { Tried } from './breaks.ts';
import { backFrom, groupWith, triedCase, triedFrom, withSide, worn } from './compare.testkit.ts';
import { lossesOf } from './difference.ts';

const breaksIn = (game: Game, tried: Tried): readonly string[] =>
  lossesOf(game, tried)
    .losses.filter(({ breaks }) => breaks)
    .map(({ kind, what, from, to }) => {
      const ends = [from, to].map((end) => (end === null ? 'none' : valueText(end)));
      return `${kind}: ${what}: ${ends.join(' to ')}`;
    });

const vortex = corpusState('p1-vortex');
type Outputs = Readonly<Record<string, PobValue>>;
const moved = (from: Outputs, to: Outputs): Tried =>
  triedFrom(withSide(vortex, { outputs: from }), withSide(vortex, { outputs: to }));
const warned = (
  game: Game,
  {
    before = [],
    now,
    notes = {},
  }: {
    readonly before?: readonly string[];
    readonly now: readonly string[];
    readonly notes?: Partial<Tried['notes']>;
  },
): readonly string[] => {
  const state = corpusState(game === 'poe1' ? 'p1-vortex' : 'p2-flameblast');
  const side = (warnings: readonly string[]): typeof state =>
    withSide(state, { facts: { warnings } });
  return breaksIn(game, triedFrom(side(before), side(now), notes));
};

describe('what breaks', () => {
  it('an unpaid skill, a short attribute, a limit, a cap and an immunity stand first', () => {
    expect(breaksIn('poe1', triedCase('p1-cospri-coc', 'remove Trickery'))).toEqual([
      "requirement: not enough Dexterity for Cospri's Malice, Jewelled Foil, which asks for 212: 222 to 206",
      "requirement: not enough Intelligence for Cospri's Malice, Jewelled Foil, which asks for 257: 293 to 88",
      'cost: Unreserved mana under 0: -363 to -373',
      'cap: Cold resistance (%), its cap is 75: 75 to 63',
      'immunity: Immunity to corrupted blood: yes to no',
    ]);
    const bonemeld = lossesOf('poe1', triedCase('p1-spectre', 'stage Bonemeld')).losses;
    expect(bonemeld.slice(0, 2).map(({ what }) => what)).toEqual([
      'not enough unreserved mana to pay for Raise Spectre (the main skill, which costs 57)',
      'more gems than sockets in Gloves',
    ]);
    const order = bonemeld.map(({ breaks }) => breaks);
    expect(order.lastIndexOf(true)).toBeLessThan(order.indexOf(false));
  });

  it('names only the skill that went unpaid, not the one that was', () => {
    expect(breaksIn('poe1', triedCase('p1-ci-winter-orb', 'empty Ring 1'))).toEqual([
      'cost: not enough unreserved mana to pay for Frost Shield: 62 to 53',
    ]);
  });

  it('sees the skill that dies while its pool rises', () => {
    const tried = moved({ Mana: 1391, ManaUnreserved: 167 }, { Mana: 1600, ManaUnreserved: -20 });
    expect(breaksIn('poe1', tried)).toEqual(['cost: Unreserved mana under 0: 167 to -20']);
    expect(breaksIn('poe1', backFrom('p1-summoner-import', 'empty Weapon 1'))).toEqual([
      'cost: not enough unreserved mana to pay for Raise Spectre (the main skill, which costs 116): 108 to 108',
    ]);
  });

  it('is not a life of 1 under Chaos Inoculation', () => {
    expect(breaksIn('poe1', triedCase('p1-vortex', 'mods immunity'))).toEqual([]);
    expect(breaksIn('poe1', moved({ LifeUnreserved: 900 }, { LifeUnreserved: 0 }))).toEqual([
      'cost: Unreserved life under 1: 900 to 0',
    ]);
  });

  it('sees an immunity that has no second source, and not one that has', () => {
    expect(breaksIn('poe1', backFrom('p1-rf-stages', 'stage level 61-80'))).toContain(
      'immunity: Immunity to ignite, how much of it is felt (%): 0 to 100',
    );
    const avoids = { IgniteAvoidChance: 100, SelfIgniteEffect: 100 };
    const feels = { IgniteAvoidChance: 0, SelfIgniteEffect: 0 };
    expect(breaksIn('poe1', moved(avoids, feels))).toEqual([]);
    expect(breaksIn('poe1', moved(avoids, { ...feels, SelfIgniteEffect: 100 }))).toEqual([
      'immunity: Immunity to ignite, chance to avoid it (%): 100 to 0',
    ]);
  });

  it('sees a main skill and a weapon set that moved', () => {
    const tried = triedCase('p2-made-two-sets', 'main skill Whirling Slash on weapon set 2');
    expect(breaksIn('poe2', tried)).toEqual([
      'requirement: not enough Strength for Corpus Spear, Grand Spear, which asks for 68: 52 to 52',
      'skill: Another main skill: Lightning Arrow to Whirling Slash',
      'skill: Another weapon set for Whirling Slash: 1 to 2',
    ]);
    const { mainSkill } = tried.base.facts;
    const onOther: Partial<BuildFacts> = {
      mainSkill: mainSkill === null ? null : { ...mainSkill, weaponSet: 2 },
    };
    const base = corpusState('p2-made-two-sets');
    expect(breaksIn('poe2', triedFrom(base, withSide(base, { facts: onOther })))).toEqual([
      'skill: Another weapon set for Lightning Arrow: 1 to 2',
    ]);
    const none = withSide(base, { facts: { mainSkill: null } });
    expect(breaksIn('poe2', triedFrom(base, none))[0]).toBe(
      'skill: No skill is left, the main skill was: Lightning Arrow to none',
    );
  });

  it('is not the main skill the caller named himself, with its weapon set', () => {
    const groups = [groupWith(['Lightning Arrow']), groupWith(['Whirling Slash'], { position: 2 })];
    const caseId = 'main skill Whirling Slash on weapon set 2';
    const base = withSide(corpusState('p2-made-two-sets'), { facts: { skillGroups: groups } });
    const now = corpusState('p2-made-two-sets', caseId);
    const named = { kind: 'main-skill', group: 2, skill: 1 } as const;
    const skillsOf = (changes: Tried['changes']): readonly string[] =>
      breaksIn('poe2', triedFrom(base, now, { changes })).filter((line) =>
        line.startsWith('skill'),
      );
    const said = [
      'skill: Another main skill: Lightning Arrow to Whirling Slash',
      'skill: Another weapon set for Whirling Slash: 1 to 2',
    ];
    expect(skillsOf([named])).toEqual([]);
    expect(chosenSkill(triedFrom(base, now, { changes: [named] }))).toEqual([
      'main skill: Lightning Arrow, now Whirling Slash',
      'weapon set: 1, now 2',
    ]);
    expect(skillsOf([{ kind: 'stage', tree: 1, items: 1, skills: 2, config: 1 }])).toEqual([]);
    expect(skillsOf([{ kind: 'sets', skills: 2 }])).toEqual([]);
    // Another change of his did it: a weapon that went, an item set, a skill that did not come of the one he named.
    expect(skillsOf([{ kind: 'empty', slot: 'Weapon 1' }])).toEqual(said);
    expect(skillsOf([{ kind: 'sets', items: 2 }])).toEqual(said);
    expect(skillsOf([{ ...named, group: 1 }])).toEqual(said);
    const none = withSide(now, { facts: { mainSkill: null } });
    expect(breaksIn('poe2', triedFrom(base, none, { changes: [named] })).at(-1)).toContain(
      'No skill is left',
    );
  });

  it('sees a part and a minion of the main skill that moved', () => {
    const { mainSkill } = vortex.facts;
    const side = (part: string | null, minion: string | null): typeof vortex =>
      withSide(vortex, {
        facts: { mainSkill: mainSkill === null ? null : { ...mainSkill, part, minion } },
      });
    expect(breaksIn('poe1', triedFrom(side('Cold', 'Imp'), side('Chill', null)))).toEqual([
      'skill: Another part of Vortex: Cold to Chill',
      'skill: Another minion of Vortex: Imp to none',
    ]);
  });

  it('sees the same skill in another group, and not a group that only changed its place', () => {
    const [left, right] = [['Vortex', 'Hypothermia'], ['Vortex']];
    const state = (
      first: readonly string[],
      second: readonly string[],
      group: number,
    ): typeof vortex =>
      withSide(vortex, {
        facts: {
          skillGroups: [groupWith(first), groupWith(second, { position: 2 })],
          mainSkill: vortex.facts.mainSkill === null ? null : { ...vortex.facts.mainSkill, group },
        },
      });
    const base = state(left, right, 1);
    expect(breaksIn('poe1', triedFrom(base, state(right, left, 2)))).toEqual([]);
    expect(breaksIn('poe1', triedFrom(base, state(left, right, 2)))).toEqual([
      'skill: Another main skill: Vortex to Vortex in another gem group',
    ]);
  });

  it('does not call an old lack new when a bigger one before it went', () => {
    const state = (name: string, need: number): typeof vortex =>
      withSide(vortex, {
        outputs: { Dex: 100, ReqDex: need },
        facts: {
          warnings: [`You do not meet the Dexterity requirement of ${name}`],
          skillGroups: [groupWith(['Grace', 'Haste'])],
        },
      });
    const base = state('Doom Bow', 163);
    expect(breaksIn('poe1', triedFrom(base, state('Grace', 150)))).toEqual([]);
    expect(breaksIn('poe1', triedFrom(base, state('Dash', 150)))).toEqual([
      'requirement: not enough Dexterity for Dash, which asks for 150: 100 to 100',
    ]);
    // R14: a warning the base had already is no break; the lack that grew is a loss (18.12.2026, a recorded build:
    // every good ring stood under a worse one for an Intelligence that was short before it).
    const deeper = lossesOf('poe1', triedFrom(base, state('Doom Bow', 170))).losses;
    expect(breaksIn('poe1', triedFrom(base, state('Doom Bow', 170)))).toEqual([]);
    expect(deeper.filter(({ what }) => what.startsWith('not enough'))).toEqual([
      {
        breaks: false,
        kind: 'output',
        what: 'not enough Dexterity for Doom Bow, short before too, which asks for 170',
        from: { kind: 'computed', value: 100 },
        to: { kind: 'computed', value: 100 },
      },
    ]);
  });

  it('keeps a warning no table knows, and says nothing of free points and a missing anoint', () => {
    expect(warned('poe2', { now: ['You have lost your way'] })).toEqual([
      'limit: PoB warns: You have lost your way: none to none',
    ]);
    expect(warned('poe2', { now: ['You have 4 Weapon set 1 passives available'] })).toEqual([]);
    expect(warned('poe1', { now: ['You have eligible items missing an anoint: Amulet'] })).toEqual(
      [],
    );
  });

  it('is no point too many of an added passive, and is one of a point that was taken away', () => {
    const now = ['You have too many passive points allocated'];
    const path = { passives: [{ id: 1, name: 'Blur' }], points: 1, pointsSpare: -1 };
    expect(warned('poe2', { now, notes: { path } })).toEqual([]);
    expect(warned('poe2', { now })).toHaveLength(1);
  });

  it('tells a damage over time at the most the game allows as a note, not as a break', () => {
    const { losses } = lossesOf('poe2', backFrom('p2-flameblast', 'empty Weapon 1'));
    expect(losses.filter(({ breaks }) => breaks)).toEqual([]);
    expect(losses.at(-1)?.what).toBe(
      'At the most the game allows, more of it gives nothing: Ignite DPS',
    );
  });
});

describe('a resistance', () => {
  it('that went down under its cap is a break, from under the cap too', () => {
    const under = { ColdResist: 70, MissingColdResist: 5 };
    expect(breaksIn('poe1', moved(under, { ColdResist: 0, MissingColdResist: 75 }))).toEqual([
      'cap: Cold resistance (%), its cap is 75: 70 to 0',
    ]);
    const ring = breaksIn('poe1', triedCase('p1-vortex', 'equip a ring'));
    expect(ring).toEqual([
      'cap: Fire resistance (%), its cap is 75: 75 to 71',
      'cap: Lightning resistance (%), its cap is 75: 75 to 45',
      'cap: Chaos resistance (%), its cap is 75: 68 to 55',
    ]);
  });

  it('that stays above its cap, or comes down to exactly the cap, is none', () => {
    const above = triedCase('p1-vortex', 'remove Cruel Preparation');
    expect(above.after.outputs.get('ColdResistOverCap')).toBe(25);
    expect(breaksIn('poe1', above)).toEqual([]);
    const full = { ColdResist: 75, MissingColdResist: 0 };
    const exact = moved(
      { ...full, ColdResistTotal: 105, ColdResistOverCap: 30 },
      { ...full, ColdResistTotal: 75, ColdResistOverCap: 0 },
    );
    expect(lossesOf('poe1', exact).losses).toEqual([]);
    expect(lossesOf('poe1', exact).moved.map(({ name }) => name)).toEqual([
      'ColdResistOverCap',
      'ColdResistTotal',
    ]);
  });

  it('to chaos does not matter under Chaos Inoculation', () => {
    const ci = { ChaosInoculation: true, ChaosMaximumHitTaken: Infinity };
    const tried = moved(
      { ...ci, ChaosResist: 40, MissingChaosResist: 35 },
      { ...ci, ChaosResist: -60, MissingChaosResist: 135 },
    );
    expect(lossesOf('poe1', tried).losses).toEqual([]);
  });
});

describe('wearable', () => {
  const touched = [{ kind: 'slot', slot: 'Ring 1' }] as const;
  const requires = { level: 70, str: 0, dex: 130, int: 200 };
  const put = (state: typeof vortex, over: Parameters<typeof worn>[2]): Tried =>
    triedFrom(
      state,
      withSide(state, { facts: { items: [worn('Ring 1', ['+20 to maximum Life'], over)] } }),
      { touched },
    );

  it('says cannot be worn now with the missing amounts', () => {
    const level = { ...vortex.facts.identity, level: 60 };
    const state = withSide(vortex, {
      facts: { identity: level },
      outputs: { Dex: 100, Int: 430, ReqDex: 130 },
    });
    const parts = lossesOf('poe1', put(state, { requires }));
    expect(parts.wearable).toEqual({
      ok: false,
      missing: [
        { what: 'level', need: 70, have: 60 },
        { what: 'dex', need: 130, have: 100 },
      ],
    });
    expect(parts.losses.slice(0, 2).map(({ breaks, what }) => [breaks, what])).toEqual([
      [true, 'cannot be worn now: Doom Loop, Gold Ring asks for level 70'],
      [true, 'cannot be worn now: Doom Loop, Gold Ring asks for Dexterity 130'],
    ]);
  });

  it.each([
    ['Ring 1', false],
    ['Squire Gloves', null],
  ])('asks the character for what an item in %s needs: %s', (slot, wearable) => {
    const after = withSide(vortex, { facts: { items: [worn(slot, [], { requires })] } });
    const low = withSide(vortex, { facts: { identity: { ...vortex.facts.identity, level: 60 } } });
    const now = withSide(after, { facts: { identity: low.facts.identity } });
    const parts = lossesOf('poe1', triedFrom(low, now, { touched: [{ kind: 'slot', slot }] }));
    expect(parts.wearable?.ok ?? null).toBe(wearable);
  });

  it('says a lack once where PoB warns of the same item', () => {
    const base = withSide(vortex, { outputs: { Dex: 100, ReqDex: 50 } });
    const after = withSide(vortex, {
      outputs: { Dex: 100, ReqDex: 130 },
      facts: {
        items: [worn('Ring 1', [], { requires })],
        warnings: ['You do not meet the Dexterity requirement of Doom Loop, Gold Ring'],
      },
    });
    expect(breaksIn('poe1', triedFrom(base, after, { touched }))).toEqual([
      'requirement: cannot be worn now: Doom Loop, Gold Ring asks for Dexterity 130: 100 to 100',
    ]);
  });

  it('is fine when the character meets it, or PoB counts no need', () => {
    const met = withSide(vortex, { outputs: { Dex: 135, ReqDex: 130 } });
    expect(lossesOf('poe1', put(met, { requires })).wearable).toEqual({ ok: true });
    const ignored = new Map(vortex.outputs).set('Dex', 10);
    ignored.delete('ReqDex');
    const state = { ...vortex, outputs: ignored };
    expect(lossesOf('poe1', put(state, { requires })).wearable).toEqual({ ok: true });
  });

  it('is asked of no item that got another anoint, and of nothing when no item came', () => {
    const low = { requires: { ...requires, level: 100 } };
    const amulet = (anoint: string): typeof vortex =>
      withSide(vortex, {
        facts: {
          items: [worn('Ring 1', [[`Allocates ${anoint}`, 'enchant'], '+9 to Dexterity'], low)],
        },
      });
    const tried = triedFrom(amulet('Blur'), amulet('Whispers of Doom'), { touched });
    expect(lossesOf('poe1', tried).wearable).toBeNull();
    expect(lossesOf('poe1', triedCase('p1-vortex', 'empty Amulet')).wearable).toBeNull();
  });
});

describe.each([
  { game: 'poe1', vendor: 'pob1', table: poe1Breaks() },
  { game: 'poe2', vendor: 'pob2', table: poe2Breaks() },
] as const)('the table of $game', ({ game, vendor, table }) => {
  const read = bundleReader(new URL(`../../../../vendor/${vendor}/src/`, import.meta.url));
  const source = (path: string): string => new TextDecoder().decode(read(path));

  it('names only warnings PoB can give', () => {
    const code = ['Modules/Build.lua', 'Modules/BuildDisplayStats.lua'].map(source).join('\n');
    const unknown = table.warnings.filter((rule) => !code.includes(rule.source));
    expect(unknown.map((rule) => rule.source)).toEqual([]);
  });

  it('reads every warning the corpus holds', () => {
    const warnings = CORPUS[game].flatMap((id) => corpusState(id).facts.warnings);
    const strange = warnings.filter(
      (line) => !table.warnings.some((rule) => rule.pattern.test(line)),
    );
    expect(warnings.length).toBeGreaterThan(3);
    expect(strange).toEqual([]);
  });

  it('names only outputs a corpus build holds', () => {
    const known = new Set(CORPUS[game].flatMap((id) => [...corpusState(id).outputs.keys()]));
    const asked = [
      ...table.warnings.flatMap(({ ends, need, cost }) => [ends, need, cost]),
      ...table.unreserved.map(({ output }) => output),
      ...table.resistances.flatMap((type) => [`${type}Resist`, `Missing${type}Resist`]),
      ...table.immunities.flatMap(({ markers }) => markers.map(({ output }) => output)),
    ].filter((name) => name !== undefined && !known.has(name));
    const code = source('Modules/CalcDefence.lua') + source('Modules/CalcPerform.lua');
    const strange = asked.filter((name) => !code.includes(`output.${name ?? ''}`));
    expect(strange).toEqual(game === 'poe1' ? ['Omni', 'ReqOmni'] : []);
  });
});
