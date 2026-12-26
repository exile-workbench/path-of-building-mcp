// @layer unit
// What a defence is looked at without: the temporary sources, what is on with no proven source, the guard skills of both games (S43 R47, T6.1).
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, mainSkill } from '../answers/answers.testkit.ts';
import { ordinal } from '../builds/build-id.ts';
import { readPob } from '../config/pob-files.testkit.ts';
import type { BuildFacts, ConfigOption, PobValue, SkillGroup } from '../engine/protocol.ts';
import { GUARD_SKILLS, needsGemIds, temporarySources } from './sources.ts';

const option = (name: string, over: Partial<ConfigOption> = {}): ConfigOption => ({
  ...{ name, label: `Label of ${name}:`, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
  ...over,
});

type Given = Partial<Pick<BuildFacts, 'flasks' | 'skillGroups' | 'mainSkill'>> & {
  readonly on?: Readonly<Record<string, PobValue>>;
};

const factsOf = (game: Game, { on = {}, ...over }: Given): BuildFacts => {
  const { facts } = corpusState(game === 'poe1' ? 'p1-vortex' : 'p2-made-two-sets');
  const input = new Map(Object.entries(on));
  return { ...facts, ...over, config: { ...facts.config, input } };
};

const sourcesIn = (
  game: Game,
  given: Given,
  options: readonly ConfigOption[] = [],
): ReturnType<typeof temporarySources>['sources'] =>
  temporarySources({ game, facts: factsOf(game, given), options, gemIds: new Map() }).sources;

describe('the temporary sources', () => {
  it('are the flasks and charms that are on, each with its slot switched off', () => {
    const flasks = [
      { slot: 'Flask 1', kind: 'flask', name: 'Life Flask', on: true },
      { slot: 'Charm 1', kind: 'charm', name: 'Ruby Charm', on: true },
      { slot: 'Charm 2', kind: 'charm', name: 'Thawing Charm', on: false },
    ] as const;

    expect(sourcesIn('poe2', { flasks })).toEqual([
      {
        ...{ name: 'Life Flask [Flask 1]', temporary: true, note: null },
        off: { kind: 'flask', slot: 'Flask 1', on: 'off' },
      },
      {
        ...{ name: 'Ruby Charm [Charm 1]', temporary: true, note: null },
        off: { kind: 'flask', slot: 'Charm 1', on: 'off' },
      },
    ]);
  });

  it.each([
    ['poe2', 'usePowerCharges', true],
    ['poe2', 'conditionKilledRecently', true],
    ['poe2', 'conditionUsedWarcryInPast8Seconds', true],
    ['poe2', 'buffOnslaught', true],
    ['poe2', 'multiplierRage', 30],
    ['poe2', 'multiplierTailwind', 10],
    ['poe2', 'conditionFullLife', true],
    // No row of the table names these, their own name does.
    ['poe1', 'useBrineCharges', true],
    ['poe1', 'buffFortification', true],
    ['poe1', 'conditionKilledLast3Seconds', true],
    ['poe1', 'conditionChangedStanceLastSecond', true],
    ['poe1', 'multiplierBeenHitRecently', 4],
  ] as const)('are the options of %s that end by themselves: %s', (game, name, value) => {
    const type = typeof value === 'number' ? 'count' : 'check';
    const [source] = sourcesIn(game, { on: { [name]: value } }, [option(name, { type })]);
    const isPoBs = readPob(game, 'Modules/ConfigOptions.lua').includes(`var = "${name}"`);

    expect(source).toMatchObject({
      temporary: true,
      off: { kind: 'config', option: name, value: type === 'count' ? 0 : false },
    });
    expect(isPoBs).toBe(true);
  });

  it('leave out the option that only says how many, it goes with its own', () => {
    const on = { usePowerCharges: true, overridePowerCharges: 3 };
    const options = [option('usePowerCharges'), option('overridePowerCharges', { type: 'count' })];

    expect(sourcesIn('poe2', { on }, options).map(({ name }) => name)).toEqual([
      'Label of usePowerCharges [usePowerCharges]',
    ]);
  });
});

describe('what the character does not prove', () => {
  const options = [
    option('usePowerCharges'),
    option('conditionEnemyShocked'),
    option('conditionLeeching'),
    option('enemyIsBoss', { type: 'list', choices: [{ value: 'Uber', label: 'Uber' }] }),
  ];
  const facts = factsOf('poe2', {
    on: {
      ...{ usePowerCharges: true, conditionEnemyShocked: true, conditionLeeching: true },
      enemyIsBoss: 'Uber',
    },
    skillGroups: [],
  });
  const found = temporarySources({ game: 'poe2', facts, options, gemIds: new Map() });

  it('is named with the reason, temporary or not', () => {
    expect(
      found.sources.map(({ name, temporary, note }) => [name.split('[')[1], temporary, note]),
    ).toEqual([
      ['usePowerCharges]', true, 'no source found on the character'],
      ['conditionEnemyShocked]', false, 'no source found on the character'],
      ['conditionLeeching]', false, 'source not checked'],
    ]);
  });

  it('stands in the basis too', () => {
    expect(found.unsourced).toEqual({
      noSource: [
        { option: 'usePowerCharges', value: true },
        { option: 'conditionEnemyShocked', value: true },
      ],
      notChecked: [{ option: 'conditionLeeching', value: true }],
    });
  });

  it('says what PoB assumes by itself, and what has no "off"', () => {
    const on = { multiplierRage: 10 };
    const rage = option('multiplierRage', { type: 'count', defaultValue: 10 });

    expect(sourcesIn('poe2', { on }, [rage])).toMatchObject([
      {
        name: 'Label of multiplierRage = 10 [multiplierRage]',
        note: 'no source found on the character, assumed by Path of Building, nobody set it',
        stays: 'it stands at the default of Path of Building, which has no "off"',
      },
    ]);
  });
});

describe('a guard skill', () => {
  const guard = group([gem('Molten Shell')]);
  const mixed = group([gem('Vortex'), gem('Steelskin')]);
  const at = (position: number, of: SkillGroup, over: Partial<SkillGroup> = {}): SkillGroup => ({
    ...of,
    ...over,
    position,
  });

  it('goes with its group when nothing else is in it', () => {
    const skillGroups = [at(1, group([gem('Vortex')])), at(2, guard)];

    expect(needsGemIds('poe1', factsOf('poe1', { skillGroups }))).toBe(false);
    expect(sourcesIn('poe1', { skillGroups })).toEqual([
      {
        ...{ name: 'Molten Shell [#2.1]', temporary: true, note: null },
        off: { kind: 'skill-choices', group: 2, skill: 1, on: 'off' },
      },
    ]);
  });

  it('goes alone where its group holds another skill, or is the main one', () => {
    const skillGroups = [at(1, guard), at(2, mixed)];
    const facts = factsOf('poe1', { skillGroups, mainSkill: mainSkill('Molten Shell') });
    const gemIds = new Map([
      ['Molten Shell', ['shell']],
      ['Steelskin', ['steel']],
    ]);
    const { sources } = temporarySources({ game: 'poe1', facts, options: [], gemIds });

    expect(needsGemIds('poe1', facts)).toBe(true);
    expect(sources).toMatchObject([
      {
        name: 'Molten Shell [#1.1, gem 1]',
        off: { group: 1, skill: 1, gem: { place: 1, gem: 'shell', on: 'off' } },
      },
      {
        name: 'Steelskin [#2.2, gem 2]',
        off: { group: 2, skill: 2, gem: { place: 2, gem: 'steel', on: 'off' } },
      },
    ]);
    expect(sourcesIn('poe1', { skillGroups: [at(2, mixed)] })).toMatchObject([
      { name: 'Steelskin [#2.2, gem 2]', stays: 'Path of Building names no single gem for it' },
    ]);
  });

  it('that is switched off, or is of the other game, is none', () => {
    const off = { ...gem('Molten Shell'), enabled: false };

    expect(sourcesIn('poe1', { skillGroups: [at(2, guard, { enabled: false })] })).toEqual([]);
    expect(sourcesIn('poe1', { skillGroups: [at(2, guard, { gems: [off] })] })).toEqual([]);
    expect(sourcesIn('poe2', { skillGroups: [at(2, guard)] })).toEqual([]);
  });

  it.each([
    // PoB 1 has the Vaal one only as a gem.
    { game: 'poe1', gemOnly: ['Vaal Immortal Call'], notSwitched: [] },
    { game: 'poe2', gemOnly: [], notSwitched: ["Nature's Exchange"] },
  ] as const)('is each one PoB has of the type Guard: $game', ({ game, gemOnly, notSwitched }) => {
    const ofType = ['act_str', 'act_dex', 'act_int', 'other'].flatMap((file) =>
      readPob(game, `Data/Skills/${file}.lua`)
        .split('\nskills[')
        .filter((block) => block.includes('[SkillType.Guard]'))
        .map((block) => /\n\tname = "([^"]+)"/u.exec(block)?.[1] ?? ''),
    );

    expect(ofType.length).toBeGreaterThan(1);
    expect([...GUARD_SKILLS[game], ...notSwitched].toSorted(ordinal)).toEqual(
      [...ofType, ...gemOnly].toSorted(ordinal),
    );
  });
});
