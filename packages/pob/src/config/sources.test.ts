// @layer unit. S40 AC18, AC19, AC20, AC24: what the assumptions of a build rest on. The tables themselves are held against PoB in source-rule.test.ts.
// The Lightning Arrow and Flameblast groups, Assassin's Mark, Disciple of the Forbidden and Mob Mentality are cut out of the facts the engine answered for the corpus builds p2-made-two-sets, p2-flameblast, p1-cospri-coc and p1-perforate. The rest, and which options are on, is written by hand with lines of PoB's data.
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { mainSkill } from '../answers/answers.testkit.ts';
import { itemWithLines as item } from '../engine/equipped-item.testkit.ts';
import type {
  BuildFacts,
  ConfigOption,
  EquippedItem,
  FlaskSlot,
  Gem,
  Passive,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';
import { assumptionsOf, type Assumption } from './sources.ts';

const gem = (name: string, more: Partial<Gem> = {}): Gem => ({
  name,
  support: false,
  enabled: true,
  level: 20,
  quality: 0,
  count: 1,
  ...more,
});
const support = (name: string): Gem => gem(name, { support: true, level: 1 });

const group = (
  skills: readonly string[],
  gems: readonly Gem[],
  more: Partial<SkillGroup> = {},
): SkillGroup => ({
  position: 1,
  label: '',
  enabled: true,
  inFullDps: false,
  slot: null,
  grantedBy: null,
  weaponSets: [1, 2],
  ...{ skills, effects: skills, mainActiveSkill: 1 },
  gems,
  ...more,
});

const passive = (name: string, texts: readonly string[], weaponSet = 0): Passive => ({
  id: 1,
  name,
  type: 'Notable',
  ascendancy: null,
  isQuestReward: false,
  choice: null,
  weaponSet,
  lines: texts,
});

type Given = {
  readonly on?: Readonly<Record<string, PobValue>>;
  readonly placeholder?: Readonly<Record<string, PobValue>>;
  readonly groups?: readonly SkillGroup[];
  readonly items?: readonly EquippedItem[];
  readonly flasks?: readonly FlaskSlot[];
  readonly passives?: readonly Passive[];
};

const NO_SETS = { active: 1, all: [{ id: 1, title: '' }] } as const;

const factsOf = (given: Given): BuildFacts => ({
  identity: {
    pobVersion: '0.25.0',
    treeVersion: '1_0',
    className: 'Ranger',
    ascendancy: 'Deadeye',
    level: 80,
    passives: 1,
    ascendancyPassives: 0,
  },
  warnings: [],
  sets: { trees: NO_SETS, items: NO_SETS, skills: NO_SETS, config: NO_SETS },
  mainSkill: mainSkill('Lightning Arrow', { weaponSet: 1 }),
  skillGroups: given.groups ?? [],
  ...{ items: given.items ?? [], spareItems: [] },
  passives: { allocated: given.passives ?? [], asked: [], unknown: [], questRewards: null },
  config: {
    input: new Map(Object.entries(given.on ?? {})),
    defaults: [],
    placeholder: new Map(Object.entries(given.placeholder ?? {})),
    ...{ customMods: [], read: [] },
  },
  flasks: given.flasks ?? [],
  lost: { gems: [], items: [], elsewhere: [], mainSkill: null },
  enemy: { level: 82, boss: 'Pinnacle' },
});

const option = (name: string, more: Partial<ConfigOption> = {}): ConfigOption => ({
  name,
  label: name,
  section: 'When In Combat',
  type: 'check',
  choices: [],
  defaultValue: null,
  defaultPlaceholder: null,
  ...more,
});

const OPTIONS = [
  option('companionInPresence', { defaultValue: true }),
  option('resistancePenalty', {
    type: 'list',
    choices: [0, -60].map((value) => ({ value, label: String(value) })),
    defaultValue: -60,
  }),
  option('usePowerCharges'),
  option('overridePowerCharges', { type: 'count' }),
  option('useFrenzyCharges'),
  option('useEnduranceCharges'),
  option('buffOnslaught'),
  option('multiplierRage', { type: 'count' }),
  option('conditionLeeching'),
  option('conditionKilledRecently'),
  option('conditionUsedWarcryRecently'),
  option('multiplierWarcryUsedRecently', { type: 'count', defaultPlaceholder: 1 }),
  option('conditionEnemyShocked'),
  option('conditionEnemyCursed'),
  option('enemyIsBoss', {
    type: 'list',
    choices: ['None', 'Boss', 'Pinnacle', 'Uber'].map((value) => ({ value, label: value })),
    defaultValue: 'Pinnacle',
  }),
] as const satisfies readonly ConfigOption[];

const listOf = (given: Given, game: Game = 'poe2'): readonly Assumption[] =>
  assumptionsOf(game, factsOf(given), OPTIONS);

const keyOf = ({ subject }: Assumption): string =>
  subject.kind === 'config' ? subject.option : subject.slot;

const one = (key: string, given: Given, game: Game = 'poe2'): Assumption => {
  const found = listOf(given, game).find((assumption) => keyOf(assumption) === key);
  if (found === undefined) {
    throw new Error(`${key} is not among the assumptions`);
  }
  return found;
};
const keysOf = (given: Given): readonly string[] => listOf(given).map(keyOf);

/** A source as a reader wants it: its name, then why it is off. */
const shown = ({ state, sources }: Assumption): string =>
  [state, ...sources.map(({ name, off }) => (off === null ? name : `${name} (${off})`))].join(
    ' | ',
  );

const LIGHTNING_ARROW = group(
  ['Lightning Arrow'],
  [gem('Lightning Arrow'), support('Rage I'), support('Pierce I')],
  { weaponSets: [1] },
);
const FLAMEBLAST = group(
  ['Flameblast'],
  [gem('Flameblast'), support("Atziri's Impatience"), support("Dialla's Desire")],
);
const POWER_ON = { usePowerCharges: true } as const;
const POWER_ON_KILL = '10% chance to gain a Power Charge on kill';

describe('an assumption that is on', () => {
  it('names its source, no source found, or source not checked', () => {
    const on = { conditionEnemyShocked: true, useFrenzyCharges: true, conditionLeeching: true };
    const given = { on, groups: [LIGHTNING_ARROW, FLAMEBLAST] };
    expect(one('conditionEnemyShocked', given)).toMatchObject({
      state: 'source',
      value: true,
      setBy: 'player',
      sources: [{ kind: 'skill', name: 'Lightning Arrow', where: 'Lightning Arrow', off: null }],
    });
    expect(shown(one('useFrenzyCharges', given))).toBe('no-source');
    expect(shown(one('conditionLeeching', given))).toBe('not-checked');
  });

  it('names every source, the line of each and where it stands', () => {
    const given = {
      on: POWER_ON,
      groups: [group(["Assassin's Mark"], [gem("Assassin's Mark")], { weaponSets: null })],
      passives: [
        passive('Disciple of the Forbidden', ['8% chance to gain a Power Charge on Kill']),
      ],
    };
    expect(one('usePowerCharges', given, 'poe1').sources).toMatchObject([
      { kind: 'skill', name: "Assassin's Mark", line: null, off: null, certainty: 'gives' },
      { kind: 'passive', where: 'passive tree', line: '8% chance to gain a Power Charge on Kill' },
    ]);
  });

  it('is not given by a line that only uses the state or asks for it', () => {
    const texts = [
      '+1 to Maximum Power Charges',
      "15% increased Damage if you've consumed a Power Charge Recently",
      '20% chance when you gain a Power Charge to gain an additional Power Charge',
      'Recover 3% of maximum Mana when you consume a Power Charge',
    ];
    expect(shown(one('usePowerCharges', { on: POWER_ON, items: [item('Belt', texts)] }))).toBe(
      'no-source',
    );
  });

  it('has no source when another line forbids it, and the line is named', () => {
    const items = [item('Belt', [POWER_ON_KILL]), item('Helmet', ['Cannot gain Power Charges'])];
    expect(one('usePowerCharges', { on: POWER_ON, items })).toMatchObject({
      state: 'no-source',
      sources: [{ where: 'Belt' }],
      forbiddenBy: { where: 'Helmet', line: 'Cannot gain Power Charges' },
    });
  });

  it('stays not checked when only a support may give it: the facts do not say whether it fits the skill', () => {
    const groups = [group(['Flameblast'], [gem('Flameblast'), support('Rage I')])];
    expect(one('multiplierRage', { on: { multiplierRage: 20 }, groups })).toMatchObject({
      state: 'not-checked',
      sources: [{ kind: 'support', name: 'Rage I', certainty: 'maybe' }],
    });
  });

  it('has no source in a support that stands in a group with no skill', () => {
    const groups = [group([], [support('Rage I')])];
    expect(shown(one('multiplierRage', { on: { multiplierRage: 20 }, groups }))).toBe(
      'no-source | Rage I (nothing-to-support)',
    );
  });

  it('stays not checked when a support keeps the skill from giving it, or PoB made no such skill', () => {
    const on = { conditionEnemyShocked: true };
    const stopped = group(['Spark'], [gem('Spark'), support('Elemental Focus')]);
    const unmade = group(['Flameblast'], [gem('Flameblast'), gem('Spark')]);
    expect(shown(one('conditionEnemyShocked', { on, groups: [stopped] }))).toBe(
      'not-checked | Spark',
    );
    expect(shown(one('conditionEnemyShocked', { on, groups: [unmade] }))).toBe(
      'not-checked | Spark',
    );
  });

  it('stays not checked for a line that grants it on a condition, or through a support in the item', () => {
    const grants =
      'Warcries have 5% Chance to grant an Endurance, Frenzy or Power Charge per Power';
    const on = { ...POWER_ON, useFrenzyCharges: true, useEnduranceCharges: true };
    const given = { on, passives: [passive('Mob Mentality', [grants])] };
    for (const option of Object.keys(on)) {
      expect(shown(one(option, given, 'poe1'))).toBe('not-checked | Mob Mentality');
    }
    const weapon = item('Weapon 1', [
      'Socketed Gems are Supported by Level 10 Power Charge On Critical',
    ]);
    expect(one('usePowerCharges', { on: POWER_ON, items: [weapon] }, 'poe1').state).toBe(
      'not-checked',
    );
  });

  it('counts a value PoB assumes as set by PoB, not by the player', () => {
    const groups = [group(['Seismic Cry'], [gem('Seismic Cry')])];
    const placeholder = { multiplierWarcryUsedRecently: 1 };
    const given = { on: { conditionUsedWarcryRecently: true }, placeholder, groups };
    expect(one('multiplierWarcryUsedRecently', given)).toMatchObject({ value: 1, setBy: 'pob' });
    expect(one('conditionUsedWarcryRecently', given).setBy).toBe('player');
  });

  it('leaves out an option PoB does not read while the one it belongs to is off', () => {
    const placeholder = { multiplierWarcryUsedRecently: 1 };
    expect(keysOf({ placeholder, on: { overridePowerCharges: 3 } })).not.toContain(
      'multiplierWarcryUsedRecently',
    );
    expect(keysOf({ on: { overridePowerCharges: 3 } })).not.toContain('overridePowerCharges');
    expect(keysOf({ on: { ...POWER_ON, overridePowerCharges: 3 } })).toContain(
      'overridePowerCharges',
    );
  });

  it('lists a list option only when the player left its default, a choice of 0 included', () => {
    const atDefault = { resistancePenalty: -60, companionInPresence: true };
    expect(keysOf({ on: atDefault })).toEqual([]);
    expect(one('resistancePenalty', { on: { resistancePenalty: 0 } })).toMatchObject({
      state: 'not-checked',
      value: 0,
      setBy: 'player',
    });
  });
});

describe('an assumption that is off', () => {
  it('is under-credited when its source is on the character', () => {
    expect(one('conditionEnemyShocked', { groups: [LIGHTNING_ARROW] })).toMatchObject({
      state: 'under-credited',
      value: null,
      setBy: null,
      sources: [{ name: 'Lightning Arrow' }],
    });
    const off = { on: { usePowerCharges: false }, items: [item('Belt', [POWER_ON_KILL])] };
    expect(one('usePowerCharges', off).state).toBe('under-credited');
  });

  it('is left out when its source is off, forbidden or only may give it', () => {
    const swapped = item('Weapon 1 Swap', [POWER_ON_KILL], { use: 'other-weapon-set' });
    const forbidden = item('Belt', [POWER_ON_KILL, 'Cannot gain Power Charges']);
    const groups = [group(['Flameblast'], [gem('Flameblast'), support('Rage I')])];
    expect([{ items: [swapped] }, { items: [forbidden] }, { groups }].flatMap(keysOf)).toEqual([]);
  });

  it('is left out when PoB turns the state on by itself', () => {
    const items = [item('Belt', ['You gain Onslaught for 4 seconds on Kill'])];
    expect(keysOf({ items })).toEqual([]);
    expect(keysOf({ groups: [group(['Despair'], [gem('Despair')])] })).toEqual([]);
    const bots = { groups: [group(['Summon Skitterbots'], [gem('Summon Skitterbots')])] };
    expect(listOf(bots, 'poe1').map(keyOf)).toEqual([]);
  });
});

describe('a switched-off source', () => {
  const flask = { slot: 'Flask 1', kind: 'flask', name: 'Silver Flask' } as const;
  const silver = (use: EquippedItem['use']) =>
    item('Flask 1', ['Onslaught'], { use, base: 'Silver Flask' });

  it('is named as switched off', () => {
    const on = { buffOnslaught: true };
    const given = { on, items: [silver('switched-off')], flasks: [{ ...flask, on: false }] };
    expect(one('buffOnslaught', given)).toMatchObject({
      state: 'switched-off',
      sources: [{ kind: 'flask', name: 'Silver Flask', where: 'Flask 1', off: 'switched-off' }],
    });
  });

  it.each([
    {
      why: 'an item of the other weapon set',
      given: { items: [item('Weapon 1 Swap', [POWER_ON_KILL], { use: 'other-weapon-set' })] },
      text: 'switched-off | Utility Belt (other-weapon-set)',
    },
    {
      why: 'a skill of the other weapon set',
      given: {
        groups: [group(['Killing Palm'], [gem('Killing Palm')], { weaponSets: [2] })],
      },
      text: 'switched-off | Killing Palm (other-weapon-set)',
    },
    {
      why: 'a passive of the other weapon set',
      given: { passives: [passive('Essence of the Storm', [POWER_ON_KILL], 2)] },
      text: 'switched-off | Essence of the Storm (other-weapon-set)',
    },
    {
      why: 'a disabled gem',
      given: { groups: [group([], [gem('Killing Palm', { enabled: false })])] },
      text: 'switched-off | Killing Palm (disabled)',
    },
    {
      why: 'a disabled group',
      given: { groups: [group([], [gem('Killing Palm')], { enabled: false })] },
      text: 'switched-off | Killing Palm (disabled)',
    },
    {
      why: 'a jewel in a socket that is not allocated',
      given: { items: [item('Jewel 7960', [POWER_ON_KILL], { use: 'no-slot', name: 'Grim Eye' })] },
      text: 'switched-off | Grim Eye, Utility Belt (no-slot)',
    },
  ])('is $why', ({ given, text }) => {
    expect(shown(one('usePowerCharges', { on: POWER_ON, ...given }))).toBe(text);
  });

  it.each([
    { slot: 'Ring 2', use: 'disabled', useCause: "Thief's Torment" },
    { slot: 'Jewel 7960', use: 'over-limit', useCause: 'The Adorned, limited to 1' },
  ] as const)('names what makes an item $use', ({ slot, use, useCause }) => {
    const items = [item(slot, [POWER_ON_KILL], { use, useCause })];
    expect(one('usePowerCharges', { on: POWER_ON, items })).toMatchObject({
      state: 'switched-off',
      sources: [{ where: slot, off: use, offCause: useCause }],
    });
  });

  it('is a skill bound to a weapon slot that is not in use', () => {
    const items = [item('Weapon 1 Swap', [], { use: 'other-weapon-set' })];
    const groups = [
      group(['Frenzy'], [gem('Frenzy')], { slot: 'Weapon 1 Swap', weaponSets: null }),
    ];
    const given = { on: { useFrenzyCharges: true }, items, groups };
    expect(shown(one('useFrenzyCharges', given, 'poe1'))).toBe(
      'switched-off | Frenzy (other-weapon-set)',
    );
  });

  it('gives way to a source that counts, and stays beside it', () => {
    const swap = item('Weapon 1 Swap', [POWER_ON_KILL], { use: 'other-weapon-set', name: 'Swap' });
    const items = [swap, item('Belt', [POWER_ON_KILL])];
    expect(shown(one('usePowerCharges', { on: POWER_ON, items }))).toBe(
      'source | Swap, Utility Belt (other-weapon-set) | Utility Belt',
    );
  });

  it('is an assumption of its own by its slot, switched on or off', () => {
    const given = { items: [silver('on')], flasks: [{ ...flask, on: true }] };
    expect(one('Flask 1', given)).toMatchObject({
      subject: { kind: 'flask', slot: 'Flask 1' },
      state: 'source',
      value: true,
    });
    expect(one('Flask 1', { flasks: [{ ...flask, on: false }] }).state).toBe('under-credited');
  });
});

describe('a play condition', () => {
  it('is a forecast at each value', () => {
    const on = { conditionKilledRecently: true, multiplierRage: 25, enemyIsBoss: 'Uber' };
    const groups = [group(['Eternal Rage'], [gem('Eternal Rage')])];
    const given = { on, groups };
    expect(one('conditionKilledRecently', given)).toMatchObject({
      state: 'play',
      value: true,
      forecastAt: [false, true],
    });
    expect(one('multiplierRage', given)).toMatchObject({
      state: 'play',
      value: 25,
      sources: [{ name: 'Eternal Rage' }],
      forecastAt: [0, 10, 20, 30],
    });
    expect(one('enemyIsBoss', given)).toMatchObject({
      state: 'play',
      forecastAt: ['None', 'Boss', 'Pinnacle', 'Uber'],
    });
  });

  it('names the boss PoB assumes by itself, and has no source when nothing can fill it', () => {
    const boss = one('enemyIsBoss', { on: { enemyIsBoss: 'Pinnacle' } });
    expect(boss).toMatchObject({ state: 'play', setBy: 'pob' });
    expect(one('multiplierRage', { on: { multiplierRage: 25 } }).state).toBe('no-source');
  });
});
