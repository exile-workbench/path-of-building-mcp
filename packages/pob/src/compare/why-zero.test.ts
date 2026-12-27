// @layer unit
// The reason of a row that moved nothing. The outputs are pairs the corpus recorded, the lines are wordings of PoB's data.
import { bundleReader } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts, Passive, SkillGroup } from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import { groupWith, triedCase, triedFrom, withSide, worn } from './compare.testkit.ts';
import { handledGemLines, handledLines, unmodelledEffects } from './no-model.ts';
import { whyOf, zeroOf } from './why-zero.ts';

type Case = {
  readonly id?: string;
  readonly caseId?: string;
  readonly before?: Partial<BuildFacts>;
  readonly now?: Partial<BuildFacts>;
  readonly notes?: Partial<TryNotes>;
  readonly outputs?: Readonly<Record<string, number>>;
};

// A pair of which the corpus says that no output moved. `now` without more differs from `before` by its items alone.
const zero = ({
  id = 'p2-made-two-sets',
  caseId = 'empty Charm 1',
  before = { items: [worn('Ring 1', ['+1 to Level of all Skills'], { name: 'Old' })] },
  now = { items: [] },
  notes = {},
  outputs = {},
}: Case): ReturnType<typeof zeroOf> => {
  const game: Game = id.startsWith('p1') ? 'poe1' : 'poe2';
  const [base, after] = [corpusState(id), corpusState(id, caseId)];
  return zeroOf(
    game,
    triedFrom(
      withSide(base, { facts: before, outputs }),
      withSide(after, { facts: now, outputs }),
      notes,
    ),
  );
};

const ring = [{ kind: 'slot', slot: 'Ring 1' }] as const;
const withRing = (...lines: readonly string[]): Partial<BuildFacts> => ({
  items: [worn('Ring 1', lines, { name: 'New' })],
});
const cautious = (): Passive => ({
  ...{
    id: 7,
    name: 'Cautious Concoctions',
    type: 'Notable',
    ascendancy: null,
    isQuestReward: false,
    choice: null,
    weaponSet: 2,
  },
  lines: ['20% increased Flask Effect'],
});

describe('a row that moved nothing', () => {
  it('of options alone says that the build reads none of them, and looks on where it reads one', () => {
    const { config } = corpusState('p2-made-two-sets').facts;
    const sides = (...read: readonly string[]): Case => ({
      before: { config: { ...config, read } },
      now: { config: { ...config, read, input: new Map([['multiplierRage', 10]]) } },
      notes: { touched: [{ kind: 'option', option: 'multiplierRage' }] },
    });
    expect(zero(sides('conditionLowLife'))).toEqual({
      code: 'option-not-read',
      text: 'Nothing in this build reads the config option multiplierRage, so no value of it moves a number',
    });
    expect(zero(sides('multiplierRage'))?.code).toBe('no-reason-found');
    const beside = {
      ...sides(),
      notes: { touched: [...ring, { kind: 'option', option: 'x' }] },
    } as const;
    expect(zero(beside)?.code).toBe('no-reason-found');
  });

  it('gives the first reason of T4 that fits, or no reason found', () => {
    const line = 'Projectiles have a warm glow';
    const avoid = '30% chance to Avoid being Stunned';
    const condition = { of: 'New, Gold Ring', line: avoid, modifier: 'Damage' } as const;
    const all: Partial<TryNotes> = {
      touched: ring,
      notRead: [{ of: 'New, Gold Ring', line }],
      noModel: [{ of: 'New, Gold Ring', line: 'Dodge Roll cannot Avoid Damage' }],
      conditions: [{ ...condition, condition: 'the enemy is Shocked', countsNow: false }],
    };
    const now = withRing(avoid, '25% reduced Attribute Requirements');
    const idle = { items: now.items?.map((item) => ({ ...item, use: 'no-slot' as const })) ?? [] };
    const before = { items: [] };
    const outputs = { StunAvoidChance: 100, Dex: 200 };
    const codeOf = (over: Case): string | undefined =>
      zero({ before, now, outputs, ...over })?.code;

    expect(codeOf({ notes: all, now: before })).toBe('same-as-now');
    expect(codeOf({ notes: all, now: idle })).toBe('not-read');
    const read = { ...all, notRead: [] };
    expect(codeOf({ notes: read, now: idle })).toBe('no-model');
    const modelled = { ...read, noModel: [] };
    expect(codeOf({ notes: modelled, now: idle })).toBe('slot-gives-nothing');
    expect(codeOf({ notes: modelled })).toBe('at-cap');
    const free = { Dex: 200, StunAvoidChance: 50 };
    expect(codeOf({ notes: modelled, outputs: free })).toBe('condition-off');
    const always = { ...modelled, conditions: [] };
    expect(codeOf({ notes: always, outputs: free })).toBe('requirement-met');
    expect(codeOf({ notes: always, outputs: free, now: withRing(avoid) })).toBe('no-reason-found');
  });

  it('names the line PoB does not read', () => {
    const notes = { touched: ring, notRead: [{ of: 'New, Gold Ring', line: 'A nonsense line' }] };
    expect(zero({ caseId: 'mods a line PoB cannot read', notes })).toEqual({
      code: 'not-read',
      text: 'PoB does not read "A nonsense line" of New, Gold Ring, so it counts for nothing here. What it is worth is not known',
    });
  });

  it('knows the effects PoB has no model for, read or not', () => {
    const notRead = [{ of: 'Quill Rain, Short Bow', line: 'Projectiles Return to you' }];
    const id = 'p1-vortex';
    const caseId = 'mods a line PoB cannot read';
    expect(zero({ id, caseId, notes: { touched: ring, notRead } })).toEqual({
      code: 'no-model',
      text: 'PoB has no model for "Projectiles Return to you" of Quill Rain, Short Bow (projectiles that come back and hit again). What it is worth is not known',
    });
  });

  it('does not blame a line PoB handles in another way', () => {
    const notes = {
      touched: ring,
      notRead: [{ of: "Kalandra's Touch, Ring", line: 'Reflects opposite Ring' }],
      noModel: [{ of: 'New', line: '+1 Suffix Modifier allowed' }],
    };
    expect(zero({ id: 'p1-vortex', caseId: 'boss Uber, then Pinnacle', notes })?.code).toBe(
      'no-reason-found',
    );
  });

  it('says why a slot gives nothing: another weapon set, a charm that is off, a limit', () => {
    const textOf = (slot: string, over: Parameters<typeof worn>[2]): string | undefined =>
      zero({
        caseId: `empty ${slot === 'Charm 1' ? slot : 'Weapon 1 Swap'}`,
        before: { items: [worn(slot, [], { name: '', ...over })] },
        notes: { touched: [{ kind: 'slot', slot }] },
      })?.text;
    expect(textOf('Weapon 1 Swap', { base: 'Grand Spear', use: 'other-weapon-set' })).toBe(
      'Grand Spear in Weapon 1 Swap gives nothing, it belongs to the weapon set the main skill does not run on',
    );
    expect(textOf('Charm 1', { base: 'Ruby Charm', use: 'switched-off' })).toBe(
      'Ruby Charm in Charm 1 gives nothing, it is switched off',
    );
    expect(
      textOf('Jewel 7960', {
        base: 'Ruby',
        use: 'over-limit',
        useCause: 'The Adorned, limited to 1',
      }),
    ).toBe(
      'Ruby in Jewel 7960 gives nothing, more of its kind are worn than count: The Adorned, limited to 1',
    );
  });

  it('does not blame the slot while another touched thing counts', () => {
    const charm = worn('Charm 1', [], { base: 'Ruby Charm', use: 'switched-off' });
    const before = { items: [charm, worn('Ring 1', [])] };
    const touched = [{ kind: 'slot', slot: 'Charm 1' }, ...ring] as const;
    expect(zero({ before, notes: { touched } })?.code).toBe('no-reason-found');
  });

  it('says it of a passive of the other weapon set', () => {
    const before = {
      passives: { allocated: [cautious()], asked: [], unknown: [], questRewards: null },
    };
    const notes = { touched: [{ kind: 'passive', id: 7 }] } as const;
    expect(zero({ caseId: 'remove Cautious Concoctions', before, now: {}, notes })).toEqual({
      code: 'slot-gives-nothing',
      text: 'Cautious Concoctions counts for weapon set 2 alone, the main skill runs on set 1',
    });
  });

  it('says it of a gem group that is off, or that the main skill does not use', () => {
    const notes = { touched: [{ kind: 'group', position: 2 }] } as const;
    const textOf = (over: Partial<SkillGroup>): string | undefined => {
      const groups = (...gems: readonly string[]): Partial<BuildFacts> => ({
        skillGroups: [groupWith(['Lightning Arrow']), groupWith(gems, { position: 2, ...over })],
      });
      return zero({ before: groups('Barrage'), now: groups('Barrage', 'Haste'), notes })?.text;
    };
    expect(textOf({ enabled: false })).toBe('the gem group of Barrage, Haste is switched off');
    expect(textOf({})).toBe(
      'The numbers are those of the main skill Lightning Arrow, and the gem group of Barrage, Haste changes none of them',
    );
  });

  it.each([
    'Rage I supports no skill of the skill group 1 (Flameblast): it needs a skill of the type (Melee and Damage)',
    'Eternal Flame I counts for nothing beside Eternal Flame II: PoB counts one of the two',
    'the skill group 1 has no active skill: its supports count for nothing',
    'Flameblast counts at level 40 with what is added to it, the highest PoB has numbers for',
    'Blur is allocated on the tree already',
  ])('takes the word of the engine: %s', (said) => {
    const notes = { assumed: ['Spark is a skill gem', said] };
    expect(zero({ notes })).toEqual({ code: 'slot-gives-nothing', text: said });
  });

  it('takes no choice of the engine for a reason', () => {
    const assumed = [
      'no item holds the skill group 5, so 6 gems were taken as the most it can have',
    ];
    expect(zero({ notes: { assumed } })?.code).toBe('no-reason-found');
  });

  it('names the output that stands at its cap, only for a line that came or went', () => {
    const line = '15% chance to Avoid being Frozen';
    const outputs = { FreezeAvoidChance: 100 };
    const notes = { touched: ring };
    expect(zero({ before: { items: [] }, now: withRing(line), outputs, notes })).toEqual({
      code: 'at-cap',
      text: `"${line}" of New, Gold Ring adds to FreezeAvoidChance, at the cap of 100% with it and without it`,
    });
    const both = { before: withRing(line), now: withRing(line, 'Can be modified'), outputs, notes };
    expect(zero(both)?.code).toBe('no-reason-found');
  });

  it('never blames a line that stood there before, nor leaves the row without a model for it', () => {
    const line = 'A nonsense line';
    const amulet = (anoint: string): Partial<BuildFacts> => ({
      items: [worn('Amulet', [[`Allocates ${anoint}`, 'enchant'], line])],
    });
    const touched = { of: 'Doom Loop, Gold Ring', line };
    const notes = {
      touched: [{ kind: 'slot', slot: 'Amulet' }],
      notRead: [touched],
      conditions: [{ ...touched, modifier: 'Life', condition: 'you are moving', countsNow: false }],
    } as const;
    expect(zero({ before: amulet('Blur'), now: amulet('Heatproof'), notes })?.code).toBe(
      'no-reason-found',
    );
    const side = (anoint: string): ReturnType<typeof corpusState> =>
      withSide(corpusState('p1-vortex'), { facts: amulet(anoint) });
    const tried = triedFrom(side('Blur'), side('Heatproof'), notes);
    expect(whyOf('poe1', tried).notRead).toEqual([]);
  });

  it('reads the lines of an anoint that came, and not those of one that stands beside it', () => {
    const notRead = ['Blur', 'Heatproof'].map((of) => ({ of, line: 'A nonsense line' }));
    const amulet = (...anoints: readonly string[]): ReturnType<typeof corpusState> => {
      const lines = anoints.map((name) => [`Allocates ${name}`, 'enchant'] as const);
      return withSide(corpusState('p1-vortex'), { facts: { items: [worn('Amulet', lines)] } });
    };
    const notes = { touched: [{ kind: 'slot', slot: 'Amulet' }], notRead } as const;
    const tried = triedFrom(amulet('Blur'), amulet('Blur', 'Heatproof'), notes);
    expect(whyOf('poe1', tried).notRead).toEqual(['Heatproof: A nonsense line']);
  });

  it('names the spare attributes beside a requirement that was met', () => {
    const outputs = { Str: 60, ReqStr: 15, Dex: 170, ReqDex: 163, Int: 50, ReqInt: 10 };
    const line = '25% reduced Attribute Requirements';
    const notes = { touched: ring };
    expect(zero({ before: { items: [] }, now: withRing(line), outputs, notes })).toEqual({
      code: 'requirement-met',
      text: `"${line}" of New, Gold Ring helps with requirements that are met already, to spare: Strength 45, Dexterity 7, Intelligence 40`,
    });
  });

  it('knows the worn anoint put in again, which PoB writes without its unscalable mark', () => {
    const amulet = (text: string): ReturnType<typeof corpusState> =>
      withSide(corpusState('p1-vortex'), { facts: { items: [worn('Amulet', [], { text })] } });
    const notes = { touched: [{ kind: 'slot', slot: 'Amulet' }] } as const;
    const of = (text: string) => amulet(`Rarity: RARE\n${text}`);
    const [held, again] = [
      of('{unscalable}{enchant}Allocates Blur'),
      of('{enchant}Allocates Blur'),
    ];
    expect(whyOf('poe1', triedFrom(held, again, notes)).zero?.code).toBe('same-as-now');
    const other = of('{enchant}Allocates Heatproof');
    expect(whyOf('poe1', triedFrom(held, other, notes)).zero?.code).toBe('no-reason-found');
  });

  it('says that nothing was changed of the control row', () => {
    expect(zero({ before: {}, now: {} })).toEqual({
      code: 'same-as-now',
      text: 'The same as now: nothing was changed',
    });
  });
});

describe('a row that moved other outputs', () => {
  it('names them and is no zero', () => {
    const tried = triedCase('p2-flameblast', 'remove Searing Heat');
    expect(zeroOf('poe2', tried)).toBeNull();
    expect(whyOf('poe2', tried)).toEqual({ gains: [], notRead: [], zero: null, assumed: [] });
  });

  it('is no zero for a line that was not read either', () => {
    const notRead = [{ of: 'New Ring', line: 'A nonsense line' }];
    const tried = triedCase('p1-vortex', 'equip a ring with a line PoB cannot read', { notRead });
    expect(whyOf('poe1', tried)).toMatchObject({
      zero: null,
      notRead: ['New Ring: A nonsense line'],
    });
  });
});

describe('an unread line of a support', () => {
  const notReadOf = (game: Game, line: string): readonly string[] => {
    const notes = { notRead: [{ of: 'A Support', line }] };
    const tried =
      game === 'poe1'
        ? triedCase('p1-vortex', 'equip a ring with a line PoB cannot read', notes)
        : triedCase('p2-flameblast', 'remove Searing Heat', notes);
    return whyOf(game, tried).notRead;
  };

  // As the window of PoB prints them. Each stands close to a line that is left out.
  it.each([
    ['poe2', 'Supported Skills Gain 25% of Damage as Extra Physical Damage'],
    ['poe2', 'Supported Skills deal 50% less Elemental Damage'],
    ['poe2', 'Remnants created by Supported Skills last for 8 seconds'],
    ['poe2', 'Pin caused by Supported Skills has 50% more duration'],
    ['poe1', 'This Gem can only Support Skill Gems requiring Level 70 or lower'],
    ['poe1', 'Supported Attack Skills cannot be used with Melee Weapons'],
    ['poe1', 'Minions from Supported Skills have 20% chance to Taunt on Hit'],
  ] as const)('that is a gap leaves the row without a model, %s: %s', (game, line) => {
    expect(notReadOf(game, line)).toEqual([`A Support: ${line}`]);
  });

  it.each(['poe1', 'poe2'] as const)(
    'that says nothing of damage, pool or cost does not, %s',
    (game) => {
      const said = handledGemLines(game).flatMap(({ example }) => notReadOf(game, example));
      expect(handledGemLines(game).length).toBeGreaterThan(0);
      expect(said).toEqual([]);
    },
  );

  it('is named with its reason where no other reason is found', () => {
    const line = 'This Gem gains 100% increased Experience';
    const notes = { notRead: [{ of: 'Enlighten', line }] };
    expect(zero({ id: 'p1-vortex', caseId: 'boss Uber, then Pinnacle', notes })).toEqual({
      code: 'no-reason-found',
      text: `No reason found: PoB answers the same for every output. What PoB does not read leaves no number wrong. "${line}" of Enlighten: it is how fast the gem levels`,
    });
  });
});

describe('what a row was measured with', () => {
  it('holds the main skill the caller chose', () => {
    const changes = [{ kind: 'main-skill', group: 2, skill: 1 }] as const;
    const tried = triedCase('p2-flameblast', 'main skill Fireball', { changes });
    expect(whyOf('poe2', tried).assumed).toEqual(['main skill: Flameblast, now Fireball']);
  });

  it('holds the choices of the engine, what was carried and what went', () => {
    const tried = triedCase('p1-vortex', 'remove Cruel Preparation', {
      assumed: ['an attribute passive took Intelligence'],
      carried: [{ kind: 'anoint', text: 'Allocates Blur' }],
      removed: [
        { id: 1, name: 'Cruel Preparation' },
        { id: 2, name: 'Energy Shield' },
      ],
    });
    expect(whyOf('poe1', tried).assumed).toEqual([
      'an attribute passive took Intelligence',
      'carried over from the old item: anoint Allocates Blur',
      'passives that went: Cruel Preparation, Energy Shield',
    ]);
  });

  it('tells the passives that went apart where a name holds a comma', () => {
    const tried = triedCase('p1-vortex', 'remove Cruel Preparation', {
      removed: [
        { id: 1, name: 'Cold Damage, Cold Ailment Duration' },
        { id: 2, name: 'Heart of Ice' },
      ],
    });
    expect(whyOf('poe1', tried).assumed).toEqual([
      'passives that went: Cold Damage, Cold Ailment Duration; Heart of Ice',
    ]);
  });
});

describe.each([
  { game: 'poe1', vendor: 'pob1' },
  { game: 'poe2', vendor: 'pob2' },
] as const)('the lines of $game without a model', ({ game, vendor }) => {
  const read = bundleReader(new URL(`../../../../vendor/${vendor}/src/Data/`, import.meta.url));
  const cache = new TextDecoder().decode(read('ModCache.lua'));
  // PoB's entry of a line: the modifiers it makes of it, then the rest it did not understand.
  const entryOf = (line: string): string | undefined =>
    cache
      .split('\n')
      .find((entry) => entry.toLowerCase().startsWith(`c["${line.toLowerCase()}"]=`));

  it('of support gems are texts of its stats', () => {
    const texts = ['gem_stat_descriptions.lua', 'stat_descriptions.lua']
      .map((file) => new TextDecoder().decode(read(`StatDescriptions/${file}`)))
      .join('\n')
      .replaceAll(String.raw`\n`, ' ');
    const wrong = handledGemLines(game).filter(({ pattern, example }) => {
      const text = `text="${example.replace(/\d+/, '{0}')}"`;
      return !pattern.test(example) || !texts.includes(text);
    });
    expect(wrong.map(({ example }) => example)).toEqual([]);
  });

  it('are lines PoB has, and makes no modifier of', () => {
    const gems = new Set(handledGemLines(game));
    const rows = [
      ...unmodelledEffects(game),
      ...handledLines(game).filter((each) => !gems.has(each)),
    ];
    const wrong = rows.filter(({ pattern, example }) => {
      const entry = entryOf(example) ?? '';
      return !pattern.test(example) || !/\]=\{(?:nil|\{\}),/.test(entry);
    });
    expect(wrong.map(({ example }) => example)).toEqual([]);
  });
});
