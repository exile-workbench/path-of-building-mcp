// @layer unit. What an earlier state hands on to a newer build of its line, and what stays behind by name.
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group, mainSkill } from '../answers/answers.testkit.ts';
import { equippedItem, itemWithLines } from '../engine/equipped-item.testkit.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import type { BuildFacts, ConfigOption, Gem, SkillGroup } from '../engine/protocol.ts';
import { maybeSetOfAll } from './carry-skills.ts';
import { carryPlan, CARRY_PARTS, type CarryPart } from './carry.ts';

const option = (name: string, over: Partial<ConfigOption> = {}): ConfigOption => ({
  ...{ name, label: `Label of ${name}:`, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null, ...over },
});
const listOf = (...values: readonly (string | number)[]): Partial<ConfigOption> => ({
  type: 'list',
  choices: values.map((value) => ({ value, label: String(value) })),
  defaultValue: values[0] ?? null,
});
const OPTIONS = [
  option('resistancePenalty', listOf(0, -30, -60)),
  option('bandit', listOf('None', 'Alira', 'Oak')),
  option('pantheonMajorGod', listOf('None', 'Solaris')),
  option('pantheonMinorGod', listOf('None', 'Garukhan')),
  option('enemyIsBoss', listOf('Pinnacle', 'Uber')),
  option('conditionEnemyShocked'),
  option('conditionUnknownToTheTable'),
  option('enemyLevel', { type: 'count', defaultPlaceholder: 84 }),
] as const;

type Config = Parameters<typeof configOf>[0];
const configOf = (
  input: Readonly<Record<string, string | number | boolean>>,
  more: Partial<BuildFacts['config']> = {},
): BuildFacts['config'] => ({
  ...{ defaults: [], placeholder: new Map([['enemyLevel', 84]]), customMods: [], read: [] },
  ...{ input: new Map(Object.entries(input)), ...more },
});

const STATES = { poe1: 'p1-vortex', poe2: 'p2-flameblast' } as const;
const facts = (over: Partial<BuildFacts>, game: 'poe1' | 'poe2' = 'poe2'): BuildFacts => ({
  ...corpusState(STATES[game]).facts,
  ...{ skillGroups: [], mainSkill: null, config: configOf({}), ...over },
});

type Plan = {
  readonly game?: 'poe1' | 'poe2';
  readonly earlier: Partial<BuildFacts>;
  readonly now: Partial<BuildFacts>;
  readonly parts?: readonly CarryPart[];
  readonly given?: readonly string[];
  readonly texts?: readonly [string, string];
  readonly setOfAll?: 1 | 2 | null;
};
const planOf = ({
  game = 'poe2',
  parts = CARRY_PARTS,
  given = [],
  texts,
  setOfAll = null,
  ...sides
}: Plan) =>
  carryPlan({
    ...{ game, parts, given, setOfAll, options: OPTIONS },
    earlier: { facts: facts(sides.earlier, game), xml: texts?.[0] ?? '<PathOfBuilding2/>' },
    now: { facts: facts(sides.now, game), xml: texts?.[1] ?? '<PathOfBuilding2/>' },
  });
const rowsOf = (plan: Plan): readonly string[] =>
  planOf(plan).changes.map(({ name, now, then, mark }) =>
    [`${name}: now ${now}`, `then ${then}`, ...(mark === null ? [] : [mark])].join(', '),
  );

const support = (name: string, over: Partial<Gem> = {}): Gem => ({
  ...gem(name),
  support: true,
  ...over,
});
const at = (position: number, gems: readonly Gem[], over: Partial<SkillGroup> = {}): SkillGroup => {
  const skills = gems.filter((one) => !one.support && one.enabled);
  return { ...group(skills), gems, position, ...over };
};
/** The text of a build with this weapon set in use. */
const inUse = (weaponSet: number): string =>
  `<PathOfBuilding2><Items weaponSet="${String(weaponSet)}"/></PathOfBuilding2>`;
/** The text of a build with one group a gem, by the attributes of each. */
const textOf = (...gems: readonly string[]): string =>
  `<PathOfBuilding><Skills activeSkillSet="1"><SkillSet id="1">${gems
    .map((attributes) => `<Skill><Gem ${attributes}/></Skill>`)
    .join('')}</SkillSet></Skills></PathOfBuilding>`;
const off = (name: string): Gem => ({ ...gem(name), enabled: false });

const config = (input: Config, more: Partial<BuildFacts['config']> = {}): Partial<BuildFacts> => ({
  config: configOf(input, more),
});

describe('the carry', () => {
  it('leaves out and names a config value with no source and a skill that is gone', () => {
    const shocked = { conditionEnemyShocked: true, conditionUnknownToTheTable: true };
    const earlier = {
      ...config(shocked),
      mainSkill: mainSkill('Herald of Ash', { group: 2 }),
      skillGroups: [at(1, [gem('Spark')]), at(2, [gem('Herald of Ash')])],
    };
    const now = { skillGroups: [at(1, [gem('Contagion')])], mainSkill: mainSkill('Contagion') };
    const plan = planOf({ earlier, now });
    expect(plan.changes.map(({ change }) => change)).toEqual([
      { kind: 'config', option: 'conditionUnknownToTheTable', value: true },
    ]);
    expect(plan.leftOut).toEqual([
      'Label of conditionEnemyShocked [conditionEnemyShocked]: no source was found on the character',
      'Herald of Ash was the main skill, the character has it no more',
      'Skills the character has no more, so nothing chosen for them went over: Spark',
    ]);
    const shocks = itemWithLines('Ring 1', ['10% chance to Shock']);
    expect(rowsOf({ earlier, now: { ...now, items: [shocks] } })[0]).toBe(
      'Label of conditionEnemyShocked [conditionEnemyShocked]: now not set, then yes',
    );
  });

  it('marks a value whose source was not checked and a forecast, and takes a set value alone', () => {
    const earlier = config(
      { enemyIsBoss: 'Uber', conditionUnknownToTheTable: true, enemyLevel: 80, gone: 1 },
      { defaults: ['enemyLevel'] },
    );
    const now = config({ enemyIsBoss: 'Pinnacle', enemyLevel: 83 });
    expect(rowsOf({ earlier, now })).toEqual([
      'Label of enemyIsBoss [enemyIsBoss]: now Pinnacle, then Uber, a forecast, only play decides it',
      'Label of conditionUnknownToTheTable [conditionUnknownToTheTable]: now not set, then yes, source not checked',
    ]);
    expect(planOf({ earlier, now }).leftOut).toEqual([
      'Label of enemyLevel [enemyLevel]: nobody set it in the earlier build, so it stays 83',
      'gone: PoB has no config option "gone".',
    ]);
    expect(rowsOf({ earlier: config({ enemyLevel: 80 }), now: {} })[0]).toContain(
      'now not set, Path of Building takes 84, then 80',
    );
  });

  it('says once that the quest rewards of an older config are on the tree now', () => {
    const earlier = config({
      'questAct 3Venom CryptsVenom Draught': '25% increased Stun Threshold',
      'questAct 1ClearfellBeira': false,
      questG2_6_FragmentAltar: 'MedallionHyenaActive',
    });
    expect(planOf({ earlier, now: config({}) })).toEqual({
      changes: [],
      leftOut: [
        'Quest rewards: 2 stand in the earlier config. They are passives of the tree now and facts of the character, so they stay as the newer build has them',
      ],
    });
  });

  it('leaves what the import read of the character itself', () => {
    const earlier = config({ resistancePenalty: -30 });
    const now = config({ resistancePenalty: -60 });
    expect(planOf({ earlier, now })).toEqual({
      changes: [],
      leftOut: [
        'Label of resistancePenalty [resistancePenalty]: it is a fact of the character and no choice, so it stays -60',
      ],
    });
  });

  it('takes bandit and both gods with no test of a source, unless the JSON held them', () => {
    const earlier = config({
      ...{ bandit: 'Alira', pantheonMajorGod: 'Solaris', pantheonMinorGod: 'Garukhan' },
    });
    const none = { bandit: 'None', pantheonMajorGod: 'None', pantheonMinorGod: 'None' };
    const now = config(none, { defaults: Object.keys(none) });
    expect(rowsOf({ game: 'poe1', earlier, now })).toEqual([
      'Label of bandit [bandit]: now None, then Alira',
      'Label of pantheonMajorGod [pantheonMajorGod]: now None, then Solaris',
      'Label of pantheonMinorGod [pantheonMinorGod]: now None, then Garukhan',
    ]);
    const told = planOf({ game: 'poe1', earlier, now, given: ['bandit'] });
    expect(told.changes).toHaveLength(2);
    expect(told.leftOut[0]).toContain('[bandit]: it is a fact of the character');
  });

  it('takes custom modifiers by the title of their block', () => {
    const block = (title: string, text: string) => ({ title, enabled: true, text });
    const earlier = config(
      {},
      { customMods: [block('Default', '10% more Damage\nYou have Onslaught'), block('Same', 'x')] },
    );
    const now = config({}, { customMods: [block('Same', 'x'), block('His', 'y')] });
    const plan = planOf({ earlier, now });
    expect(plan.changes).toEqual([
      {
        change: {
          ...{ kind: 'custom-mods', title: 'Default', on: true },
          text: '10% more Damage\nYou have Onslaught',
        },
        name: 'Custom modifiers "Default"',
        now: 'not there',
        then: 'on, "10% more Damage / You have Onslaught"',
        mark: 'source not checked',
      },
    ]);
    expect(plan.leftOut).toEqual([
      'Custom modifiers "His": the earlier build has no block of that title, so it stays',
    ]);
    const twice = config({}, { customMods: [block('A', 'x'), block('A', 'z')] });
    expect(planOf({ earlier: twice, now: {} })).toEqual({
      changes: [],
      leftOut: [
        'Custom modifiers "A": several blocks have that title, so a change cannot name one',
      ],
    });
  });

  it('S40 R31: takes the options with no custom modifier, which is a what-if, when only they are asked for', () => {
    const block = { title: 'mine', text: '+50% to maximum Fire Resistance', enabled: true };
    const earlier = { config: configOf({ enemyIsBoss: 'Uber' }, { customMods: [block] }) };
    const kinds = (parts: readonly CarryPart[]) =>
      planOf({ earlier, now: {}, parts }).changes.map(({ change }) => change.kind);
    expect(kinds(['options'])).toEqual(['config']);
    expect(kinds(['config'])).toEqual(['config', 'custom-mods']);
  });

  it('switches a flask on where the same base still stands, and an option it gives has its source', () => {
    const flask = (slot: string, name: string, state: 'on' | 'off') =>
      ({ slot, name, kind: 'flask', on: state === 'on' }) as const;
    const worn = (slot: string, base: string, use: 'on' | 'switched-off') =>
      equippedItem({ slot, base, use });
    const earlier = {
      flasks: [
        flask('Flask 1', 'A', 'on'),
        flask('Flask 2', 'B', 'on'),
        flask('Flask 3', 'C', 'on'),
      ],
      items: [worn('Flask 1', 'Ruby', 'on'), worn('Flask 2', 'Gold', 'on')],
    };
    const now = {
      flasks: [flask('Flask 1', 'A of Ice', 'off'), flask('Flask 2', 'D', 'off')],
      items: [worn('Flask 1', 'Ruby', 'switched-off'), worn('Flask 2', 'Jade', 'switched-off')],
    };
    expect(rowsOf({ earlier, now })).toEqual(['Flask 1 (A of Ice): now off, then on']);
    expect(planOf({ earlier, now }).leftOut).toEqual([
      'Flask 2: B was on, the character has D there',
      'Flask 3: C was on, the character has nothing there',
    ]);
  });
});

describe('the carry of skills', () => {
  it('finds the main skill by what it is, with its part and weapon set, when a support changed', () => {
    const earlier = {
      mainSkill: mainSkill('Spark', { group: 3, part: 'Two waves', stages: 4, minion: null }),
      skillGroups: [
        at(1, [gem('Spark')], { weaponSets: [1, 2] }),
        at(3, [gem('Arc'), gem('Spark'), support('Pierce'), support('Fork')], {
          ...{ weaponSets: [2], mainActiveSkill: 2 },
        }),
      ],
    };
    const now = {
      mainSkill: mainSkill('Barrage', { group: 1 }),
      skillGroups: [
        at(1, [gem('Barrage')], { weaponSets: [1, 2] }),
        at(2, [gem('Arc'), gem('Spark'), support('Pierce'), support('Chain')], {
          weaponSets: [1, 2],
        }),
        at(4, [gem('Spark')], { weaponSets: [1, 2] }),
      ],
    };
    expect(planOf({ earlier, now }).changes.map(({ change }) => change)).toEqual([
      { kind: 'main-skill', skill: '#2.2' },
      { kind: 'weapon-sets', skill: '#2.1', sets: [2] },
      { kind: 'skill-choices', skill: '#2.2', part: 'Two waves' },
      { kind: 'skill-choices', skill: '#2.2', stages: 4 },
    ]);
    expect(rowsOf({ earlier, now, parts: ['weapon-sets'] })).toEqual([
      'Weapon sets of Arc, Spark: now 1 and 2, then 2',
    ]);
    expect(rowsOf({ earlier, now: earlier })).toEqual([]);
  });

  it('names the skills that follow the weapon set in use, when that is another one and stays behind', () => {
    const groups = (sets: readonly number[]) => ({
      skillGroups: [at(1, [gem('Eternal Rage')], { weaponSets: sets })],
    });
    const left = (
      was: number,
      sets: readonly number[],
      parts: readonly CarryPart[] = CARRY_PARTS,
    ) =>
      planOf({
        ...{ earlier: groups(sets), now: groups([1, 2]), parts, texts: [inUse(was), inUse(1)] },
      }).leftOut;

    expect(left(2, [1, 2])).toEqual([
      'The weapon set in use, 2 in the earlier build and 1 here: a skill open to both runs on set 1 here, Eternal Rage. {"kind":"weapon-sets","skill":"all","sets":[2]} puts every skill that can run there on set 2',
    ]);
    expect(left(1, [1, 2])).toEqual([]);
    expect(left(2, [2])).toEqual([]);
    expect(left(2, [1, 2], ['main-skill'])).toEqual([]);
  });

  it('puts every skill on the set all of them had, a new one too, in one change', () => {
    const earlier = { skillGroups: [at(1, [gem('Spark')], { weaponSets: [2] })] };
    const now = {
      skillGroups: [
        at(1, [gem('Arc')], { weaponSets: [1, 2] }),
        at(2, [gem('Spark')], { weaponSets: [1, 2] }),
      ],
    };
    const plan = (setOfAll: 2 | null) =>
      planOf({ earlier, now, parts: ['weapon-sets'], texts: [inUse(2), inUse(1)], setOfAll });
    expect(plan(2)).toEqual({
      changes: [
        {
          change: { kind: 'weapon-sets', skill: 'all', sets: [2] },
          ...{ name: 'Weapon set of every skill that can run there', mark: null },
          ...{ now: 'set 1 in use', then: 'set 2' },
        },
      ],
      leftOut: [],
    });
    expect(plan(null).changes.map(({ change }) => change)).toEqual([
      { kind: 'weapon-sets', skill: '#2.1', sets: [2] },
    ]);
  });

  it('asks whether all stood on one set only where that set is in use there, not here, and a skill is on it alone', () => {
    const side = (used: 1 | 2, sets: readonly number[]) => ({
      facts: facts({ skillGroups: [at(1, [gem('Spark')], { weaponSets: sets })] }),
      xml: inUse(used),
    });
    const bare = side(1, [1, 2]);
    expect(maybeSetOfAll({ earlier: side(2, [2]), now: bare })).toBe(2);
    expect(maybeSetOfAll({ earlier: side(1, [2]), now: bare })).toBeNull();
    expect(maybeSetOfAll({ earlier: side(1, [1]), now: bare })).toBeNull();
    expect(maybeSetOfAll({ earlier: side(2, [1, 2]), now: bare })).toBeNull();
  });

  it('switches gems and groups that were off, and knows them though PoB lists no skill of them', () => {
    const earlier = {
      skillGroups: [
        at(1, [gem('Arc'), support('Fork', { enabled: false })]),
        at(2, [gem('Grace')], { enabled: false, skills: [], effects: [] }),
        at(3, [off('Haste'), gem('Clarity')]),
      ],
    };
    const now = {
      skillGroups: [
        at(1, [gem('Grace')]),
        at(2, [gem('Haste'), gem('Clarity')]),
        at(3, [gem('Arc'), support('Fork')]),
      ],
    };
    const plan = planOf({ earlier, now });
    expect(plan.leftOut).toEqual([]);
    expect(plan.changes.map(({ change }) => change)).toEqual([
      { kind: 'skill-choices', skill: '#2.1', gem: 'Haste', on: false },
      { kind: 'skill-choices', skill: '#3.1', gem: 'Fork', on: false },
      { kind: 'skill-choices', skill: '#1.1', on: false },
    ]);
  });

  it('takes the skill of the Squire over, after the gems in him are switched, for PoB knows it by its place', () => {
    const summons = (...more: readonly Gem[]) => ({
      skillGroups: [at(1, [gem('Summon Squire'), ...more], { skills: ['Summon Squire'] })],
    });
    const his = (skill: string | null) => ({ squire: { ...HIS_FACTS, skill } });
    const bell = { ...summons(gem('Tempest Bell')), ...his('Tempest Bell') };
    const bothOn = summons(gem('Tempest Bell'), gem('Sunder'));
    const earlier = { ...summons(gem('Tempest Bell'), off('Sunder')), ...his('Tempest Bell') };
    const plan = planOf({ earlier, now: { ...bothOn, ...his('Whirling Assault') } });
    expect(plan).toMatchObject({
      changes: [
        { change: { kind: 'skill-choices', skill: '#1.1', gem: 'Sunder', on: false } },
        {
          change: { kind: 'skill-choices', skill: '#1.1', minionSkill: 'Tempest Bell' },
          ...{ name: "The Squire's skill", now: 'Whirling Assault', then: 'Tempest Bell' },
        },
      ],
      leftOut: [],
    });
    for (const skill of ['Tempest Bell', null]) {
      expect(planOf({ earlier: { ...bell, ...his(skill) }, now: bell }).changes).toEqual([]);
    }
  });

  it('names the skill of another minion, which PoB has no name for', () => {
    const text = (place: string): string => textOf(`nameSpec="Raise Spectre"${place}`);
    const [first, second] = [' skillMinionSkill="1"', ' skillMinionSkill="2"'];
    const left = (was: string, is: string, main = mainSkill('Arc')) => {
      const side = { skillGroups: [at(1, [gem('Raise Spectre')])], mainSkill: main };
      return planOf({ earlier: side, now: side, texts: [text(was), text(is)] }).leftOut;
    };
    const row =
      'The skill the minion of Raise Spectre uses: another one was chosen, and Path of Building names that of the Squire alone: pick it with `change`, kind `skill-choices`, `minion_skill`';
    expect(left(second, '')).toEqual([row]);
    expect(left(second, '', mainSkill('Raise Spectre'))).toEqual([row]);
    const same = [left(second, second), left(first, ''), left('', second)];
    expect(same).toEqual([[], [], []]);
  });

  it('reads stages and a second effect from the texts, and names a part it has no name of', () => {
    const vaal = (...skills: readonly string[]): SkillGroup => ({
      ...at(1, [gem('Vaal Grace')]),
      ...{ skills, effects: skills },
    });
    const arc = [at(2, [gem('Arc')]), at(3, [gem('Wither')])];
    const plan = planOf({
      game: 'poe1',
      earlier: { skillGroups: [vaal('Vaal Grace', 'Grace'), ...arc] },
      now: { skillGroups: [vaal('Vaal Grace'), ...arc] },
      texts: [
        textOf(
          'nameSpec="Vaal Grace" enableGlobal2="true"',
          'nameSpec="Arc" enableGlobal2="true" skillPart="2"',
          'nameSpec="Wither" skillStageCount="15"',
        ),
        textOf('nameSpec="Vaal Grace"', 'nameSpec="Arc"', 'nameSpec="Wither"'),
      ],
    });
    expect(plan.changes.map(({ change }) => change)).toEqual([
      { kind: 'skill-choices', skill: '#1.1', secondEffect: true },
      { kind: 'skill-choices', skill: '#3.1', stages: 15 },
    ]);
    expect(plan.leftOut).toEqual([
      'The part of Arc: another one was chosen, and Path of Building names that of the main skill alone: pick it with `change`, kind `skill-choices`',
    ]);
  });
});
