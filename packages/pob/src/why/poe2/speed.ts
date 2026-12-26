// The formulas of PoE2 for the uses per second and the level of the gem, as PoB counts them.
import type { FormulaTable, TableFormula } from '../table.ts';
import {
  formulaOf,
  group,
  number,
  output,
  step,
  value,
  valueOf,
  type Case,
  type Lines,
  type Part,
  type StepOf,
} from './parts-of-formula.ts';
import {
  data,
  flag,
  HANDS,
  inBoth,
  ofBoth,
  passCase,
  passLines,
  passNumber,
  rule,
  shownIn,
  sourceOf,
  type Pass,
} from './skill.ts';

const hundredths = { how: 'nearest', digits: 2 } as const;

/** The seconds of one use before the speed. */
const baseTime = ({ pass, isTimeSet }: Pick<Uses, 'pass' | 'isTimeSet'>): readonly StepOf[] => {
  const added = group(passLines(pass)('BASE', 'seconds added to the base time', 'Speed'));
  const whole = (terms: readonly Part[]): StepOf => ({
    ...{ id: 'base time', label: 'base time of one use', joined: 'sum', terms },
  });
  if (pass === 'skill') {
    const time = isTimeSet
      ? value(valueOf('skill-data', 'castTimeOverride'), 'cast time the skill sets')
      : value(valueOf('skill-effect', 'grantedEffect', 'castTime'), 'cast time of the skill', {
          absent: 1,
        });
    return [whole([time, added])];
  }
  const general = passLines('skill');
  return [
    {
      ...{ id: 'base time', label: 'base time of one attack', joined: 'product' },
      terms: [
        step('time of the weapon'),
        group(general('INC', 'attack time', 'SkillAttackTime')),
        group(general('MORE', 'attack time', 'SkillAttackTime')),
      ],
    },
    {
      ...{ id: 'time of the weapon', label: 'time of one attack of the weapon', joined: 'sum' },
      terms: [step('one over its rate'), step('time the skill adds'), added],
    },
    {
      ...{ id: 'time the skill adds', label: 'time the skill adds to it', joined: 'quotient' },
      terms: [
        value(valueOf('skill-data', 'additionalAttackTime'), 'seconds the skill adds', {
          absent: 0,
        }),
        value(valueOf('skill-data', 'attackSpeedMultiplier'), 'attack speed of the skill', {
          ...{ use: 'percent', absent: 0 },
        }),
      ],
    },
    {
      ...{ id: 'one over its rate', label: 'one over the attack rate', joined: 'quotient' },
      terms: [
        ...(pass === 'off-hand' && isTimeSet
          ? [
              value(valueOf('skill-data', 'attackTime'), 'milliseconds of one attack by the skill'),
              number('milliseconds of a second', 1000),
            ]
          : [
              number('a second', 1),
              value(valueOf(sourceOf(pass), 'AttackRate'), 'attack rate of the weapon', {
                absent: 1,
              }),
            ]),
        value(valueOf('skill-data', 'attackSpeedMultiplier'), 'attack speed of the skill', {
          ...{ use: 'percent', absent: 0 },
        }),
      ],
    },
  ];
};

/** Who uses the skill: the character and a totem have an action speed of their own, what works by itself has none. */
const USERS = ['character', 'totem', 'itself'] as const;
type User = (typeof USERS)[number];

const YES_AND_NO = [true, false] as const;

type Uses = {
  readonly pass: Pass;
  /** The skill sets the time of a cast, or of an attack with the off hand, itself. */
  readonly isTimeSet: boolean;
  readonly isCooling: boolean;
  readonly user: User;
  /** A crossbow: its bolts are fired, then it is reloaded. */
  readonly isReloaded: boolean;
};

const actionSpeed = (user: User): readonly Part[] => {
  switch (user) {
    case 'character':
      return [output('ActionSpeedMod', 'action speed')];
    case 'totem':
      return [output('TotemActionSpeed', 'action speed of the totem')];
    case 'itself':
      return [];
  }
};

const repeats = () => output('Repeats', 'repeats', { absent: 1 });

/** "Crossbows: Adjust attack speed values" of `calcs.offence`: all bolts over the time to fire them and to reload. */
const reloadSteps = (pass: Pass): readonly StepOf[] => {
  const bolts = passNumber(pass, 'EffectiveBoltCount', 'bolts of one load')();
  return [
    {
      ...{ id: 'speed', output: 'Speed', label: 'bolts per second', joined: 'quotient' },
      terms: [bolts, step('time of a load')],
    },
    {
      ...{ id: 'time of a load', label: 'time to fire a load and to reload', joined: 'sum' },
      terms: [
        step('firing time'),
        passNumber(pass, 'EffectiveReloadTime', 'reload time')({ ask: 'EffectiveReloadTime' }),
      ],
    },
    {
      ...{ id: 'firing time', label: 'time to fire a load', joined: 'quotient' },
      terms: [bolts, step('firing rate')],
    },
  ];
};

const byTheCooldown = (): StepOf => ({
  ...{ id: 'by the cooldown', label: 'uses the cooldown allows', joined: 'quotient' },
  terms: [repeats(), value(valueOf('outputs', 'Cooldown'), 'cooldown', { ask: 'Cooldown' })],
});

/** "Calculate attack/cast speed" of `calcs.offence` (vendor/pob2/src/Modules/CalcOffence.lua), its last branch. */
const speedSteps = ({ pass, isTimeSet, isCooling, user, isReloaded }: Uses): readonly StepOf[] => {
  const pace = pass === 'skill' ? 'cast speed' : 'attack speed';
  const lines = passLines(pass);
  return [
    {
      ...{ label: 'uses per second', joined: 'lowest' },
      ...(isReloaded
        ? { id: 'firing rate', ...shownIn(pass, 'FiringRate') }
        : { id: 'speed', output: 'Speed' }),
      terms: [
        step('own speed'),
        ...(isCooling ? [step('by the cooldown')] : []),
        step('by the server'),
      ],
    },
    ...(isCooling ? [byTheCooldown()] : []),
    {
      ...{ id: 'by the server', label: 'uses the server counts', joined: 'product' },
      terms: [value(valueOf('constants', 'ServerTickRate'), 'ticks per second'), repeats()],
    },
    {
      ...{ id: 'own speed', label: `uses per second by ${pace}`, joined: 'product' },
      terms: [step('one over the time'), ...actionSpeed(user)],
    },
    {
      ...{ id: 'one over the time', label: 'one over the time of a use', joined: 'quotient' },
      terms: [number('a second', 1), step('time')],
    },
    {
      ...{ id: 'time', label: 'time of one use', joined: 'sum' },
      terms: [
        step('sped up'),
        group(lines('BASE', 'attack time added at the end', 'TotalAttackTime')),
        group(lines('BASE', 'cast time added at the end', 'TotalCastTime')),
      ],
    },
    {
      ...{ id: 'sped up', label: 'base time at this speed', joined: 'quotient' },
      terms: [step('base time'), step('factor')],
    },
    {
      ...{ id: 'factor', label: pace, joined: 'product', round: hundredths },
      terms: [group(lines('INC', pace, 'Speed')), group(lines('MORE', pace, 'Speed'))],
    },
    ...baseTime({ pass, isTimeSet }),
  ];
};

/** An attack with two weapons takes turns: two over the time of one attack with each, `combineStat` in its mode "HARMONICMEAN". */
const speedOfBoth = (): readonly StepOf[] => [
  {
    ...{ id: 'speed', output: 'Speed', label: 'uses per second, both hands', joined: 'quotient' },
    terms: [number('two attacks', 2), step('time of both')],
  },
  {
    ...{ id: 'time of both', label: 'time of one attack with each hand', joined: 'sum' },
    terms: inBoth('speed').map((each) => step(`time by ${each}`)),
  },
  ...inBoth('speed').map((each): StepOf => ({
    ...{ id: `time by ${each}`, label: `time of one attack, ${each}`, joined: 'quotient' },
    terms: [number('a second', 1), step(each)],
  })),
];

const castTime = () => valueOf('skill-effect', 'grantedEffect', 'castTime');

/** Its branches before the last, in their order: a skill of no time and one no speed changes. */
const setSpeeds = (): FormulaTable => {
  const shown = { id: 'speed', output: 'Speed', label: 'uses per second' } as const;
  return [
    formulaOf({
      outputs: ['Speed'],
      when: [
        { value: castTime(), equals: 0 },
        data('castTimeOverride', 'off'),
        data('triggered', 'off'),
      ],
      steps: [{ ...shown, joined: 'sum', terms: [number('the skill takes no time', 0)] }],
    }),
    formulaOf({
      outputs: ['Speed'],
      when: [data('timeOverride', 'off'), data('fixedCastTime', 'on')],
      steps: [
        {
          ...{ ...shown, joined: 'quotient' },
          terms: [number('a second', 1), value(castTime(), 'time of one use, no speed changes it')],
        },
      ],
    }),
  ];
};

const userCase = (user: User): readonly Case[] => [
  flag('selfCast', user === 'character' ? 'on' : 'off'),
  flag('totem', user === 'totem' ? 'on' : 'off'),
];

/** The last branch. A triggered skill, a warcry and a skill that sets its time another way have no formula. */
const ownSpeeds = (): FormulaTable => {
  const free = rule(['the cooldown does not limit it', 'CooldownDoesNotLimitSkillSpeed'], {
    holds: false,
  });
  const cooldown = { value: valueOf('outputs', 'Cooldown'), holds: true } as const;
  const uses = HANDS.flatMap((hands) =>
    (hands === 'main-hand' ? [false] : YES_AND_NO).map((isTimeSet) => ({ hands, isTimeSet })),
  )
    .flatMap((use) => USERS.map((user) => ({ ...use, user })))
    .flatMap((use) => YES_AND_NO.map((isCooling) => ({ ...use, isCooling })))
    .flatMap((use) =>
      (use.hands === 'skill' ? [false] : YES_AND_NO).map((isReloaded) => ({ ...use, isReloaded })),
    );
  return uses.map(({ hands, ...use }) => {
    const { user, isTimeSet, isCooling, isReloaded } = use;
    const steps = (pass: Pass): readonly StepOf[] => [
      ...(isReloaded ? reloadSteps(pass) : []),
      ...speedSteps({ pass, ...use }),
    ];
    return formulaOf({
      outputs: ['Speed'],
      when: [
        ...passCase(hands),
        ...userCase(user),
        flag('warcry', 'off'),
        ...(['timeOverride', 'triggered', 'castTimeOverridesAttackTime'] as const).map((name) =>
          data(name, 'off'),
        ),
        data('reloadTime', isReloaded ? 'on' : 'off'),
        // The main hand takes the time of its weapon even then.
        ...(isTimeSet ? [data(hands === 'skill' ? 'castTimeOverride' : 'attackTime', 'on')] : []),
        ...(isCooling ? [cooldown, free] : []),
      ],
      steps: hands === 'both' ? [...speedOfBoth(), ...ofBoth(steps)] : steps(hands),
    });
  });
};

/** The lines that make the level of the main skill, the gem's own level first: `output.GemLevel` of `calcs.perform` (vendor/pob2/src/Modules/CalcPerform.lua). */
export const levelLines = (): readonly Lines[] => {
  const lines = passLines('skill');
  return [
    lines('BASE', 'level of the gem', 'GemLevel'),
    lines('BASE', 'levels from supports', 'GemSupportLevel'),
    lines('BASE', 'levels from items and passives', 'GemGlobalLevel'),
    lines('BASE', 'level from corruption', 'GemCorruptionLevel'),
  ];
};

const gemLevel = (level: 'its own' | 'of another'): TableFormula => {
  const lines = levelLines();
  const isInherited = level === 'of another';
  return formulaOf({
    outputs: ['GemLevel'],
    when: [data('inheritsGemLevel', isInherited ? 'on' : 'off')],
    steps: [
      {
        ...{ id: 'level', output: 'GemLevel', label: 'level of the main skill', joined: 'sum' },
        terms: (isInherited ? lines.slice(0, 1) : lines).map((each) => group(each)),
        least: number('the least level', 1),
      },
    ],
  });
};

/** `calcs.actionSpeedMod` is in no formula here: PoB adds only a part of its lines by a rule of its own. */
export const speedFormulas = (): FormulaTable => [
  ...setSpeeds(),
  ...ownSpeeds(),
  gemLevel('of another'),
  gemLevel('its own'),
];
