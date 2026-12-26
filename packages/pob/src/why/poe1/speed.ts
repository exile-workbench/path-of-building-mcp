// The uses per second of a skill of PoE1 (S44 "The formulas"), read under "Calculate how often you hit" of `P1:Modules/CalcOffence.lua` at the pin.
import {
  dataOf,
  flagOf,
  heldOutput,
  idOf,
  off,
  ofHand,
  ofPass,
  ofSkill,
  ofSource,
  on,
  shownBy,
} from './passes.ts';
import type { Pass, Way } from './passes.ts';
import { constant, group, held, lines, modOf, output, outputOf, ownOf, step } from './terms.ts';
import type { Case, DraftStep, Part } from './terms.ts';

// "Calculate attack/cast speed", the last branch: the time of one use, then the action speed, the cooldown and the server's
// ticks. A warcry, a fixed time and a skill with no time of its own are other branches and are listed.
const useTime = (pass: Pass, base: 'of its own' | 'of the skill'): readonly DraftStep[] => {
  const { actor } = pass;
  const time = idOf(pass, 'time');
  const attackRate = ofSource(pass, 'attacks per second of the weapon', {
    ...{ name: 'AttackRate', absent: 1 },
  });
  const effectTime = held(
    'time of the skill',
    { actor, of: 'skill-effect', path: ['grantedEffect', 'castTime'] },
    { absent: 1 },
  );
  const ownTime = held('time of the skill', {
    actor,
    of: 'skill-data',
    path: ['castTimeOverride'],
  });
  if (pass.set === 'skill') {
    return [
      {
        ...{ id: time, output: null, label: 'Time of one use before the speed', joined: 'sum' },
        terms: [base === 'of its own' ? ownTime : effectTime],
      },
    ];
  }
  return [
    {
      ...{ id: time, output: null, label: 'Time of one attack', joined: 'product' },
      terms: [
        step('time of the weapon', idOf(pass, 'time of the weapon')),
        ...modOf(ofSkill(actor), 'attack time', ['SkillAttackTime']),
      ],
    },
    {
      ...{ id: idOf(pass, 'time of the weapon'), output: null, label: 'Time of the weapon' },
      joined: 'sum',
      terms: [
        step('1 / attacks per second', idOf(pass, 'time of one swing')),
        lines(group(ofPass(pass), 'attack time', { type: 'BASE', names: ['Speed'] })),
      ],
    },
    {
      ...{ id: idOf(pass, 'time of one swing'), output: null, joined: 'quotient' },
      label: 'Time of one attack with the weapon',
      terms: [constant('one second', 1), step('attacks per second', idOf(pass, 'attack rate'))],
    },
    {
      ...{ id: idOf(pass, 'attack rate'), output: null, label: 'Attacks per second of the weapon' },
      joined: 'product',
      terms: [
        attackRate,
        held(
          'attack speed of the skill',
          { actor, of: 'skill-data', path: ['attackSpeedMultiplier'] },
          { use: 'percent', absent: 0 },
        ),
      ],
    },
  ];
};

type Use = {
  readonly cooldown: 'none' | 'has one';
  readonly base: 'of its own' | 'of the skill';
  /** Whose action speed counts. */
  readonly action: 'own' | 'of the totem' | 'none';
};

const repeatsOf = (pass: Pass): Part =>
  output('repeats of one use', outputOf(pass.actor, 'Repeats'), { absent: 1 });

const cooledSteps = (pass: Pass): readonly DraftStep[] => [
  {
    ...{ id: idOf(pass, 'use rate cooled'), output: null, joined: 'sum' },
    label: 'Uses per second with the cooldown',
    terms: [step('uses per second', idOf(pass, 'use rate'))],
    cap: step('uses the cooldown allows', `${pass.actor} cooldown rate`),
  },
  {
    ...{ id: `${pass.actor} cooldown rate`, output: null, joined: 'quotient' },
    label: 'Uses the cooldown allows',
    terms: [repeatsOf(pass), output('cooldown', outputOf(pass.actor, 'Cooldown'))],
  },
];

const tickStep = (pass: Pass): DraftStep => ({
  ...{ id: `${pass.actor} tick rate`, output: null, label: "Uses the server's ticks allow" },
  joined: 'product',
  terms: [
    held("the server's ticks", { actor: pass.actor, of: 'constants', path: ['ServerTickRate'] }),
    repeatsOf(pass),
  ],
});

const actionOf = ({ actor }: Pass, action: Use['action']): readonly Part[] => {
  switch (action) {
    case 'own':
      return [output('action speed', outputOf(actor, 'ActionSpeedMod'))];
    case 'of the totem':
      return [
        lines(
          group(ownOf(actor), 'action speed of totems', {
            type: 'INC',
            names: ['TotemActionSpeed'],
          }),
        ),
      ];
    case 'none':
      return [];
  }
};

const usesOf = (pass: Pass, { cooldown, base, action }: Use): readonly DraftStep[] => {
  const { actor } = pass;
  const own = ofPass(pass);
  const uses = 'uses per second';
  return [
    {
      ...{ id: idOf(pass, 'speed'), output: shownBy(pass, 'Speed'), label: 'Uses per second' },
      joined: 'sum',
      terms: [step(uses, idOf(pass, cooldown === 'none' ? 'use rate' : 'use rate cooled'))],
      cap: step("the server's ticks", `${actor} tick rate`),
    },
    ...(cooldown === 'none' ? [] : cooledSteps(pass)),
    {
      ...{ id: idOf(pass, 'use rate'), output: null, joined: 'product' },
      label: 'Uses per second before the limits',
      terms: [step('1 / time', idOf(pass, 'uses by time')), ...actionOf(pass, action)],
    },
    {
      ...{ id: idOf(pass, 'uses by time'), output: null, joined: 'quotient' },
      label: 'Uses per second before the action speed',
      terms: [constant('one second', 1), step('time of one use', idOf(pass, 'whole time'))],
    },
    {
      ...{ id: idOf(pass, 'whole time'), output: null, label: 'Time of one use', joined: 'sum' },
      terms: [
        step('time with the speed', idOf(pass, 'time with the speed')),
        lines(group(own, 'added time', { type: 'BASE', names: ['TotalAttackTime'] })),
        lines(group(own, 'added time', { type: 'BASE', names: ['TotalCastTime'] })),
      ],
    },
    {
      ...{ id: idOf(pass, 'time with the speed'), output: null, joined: 'quotient' },
      label: 'Time of one use with the speed',
      terms: [step('base time', idOf(pass, 'time')), step('speed', idOf(pass, 'speed factor'))],
    },
    {
      ...{ id: idOf(pass, 'speed factor'), output: null, label: 'Attack or cast speed' },
      ...{ joined: 'product', round: { how: 'nearest', digits: 2 } },
      terms: modOf(own, 'attack or cast speed', ['Speed']),
    },
    ...useTime(pass, base),
    tickStep(pass),
  ];
};

/** One branch of PoB's code for the uses per second. */
export type SpeedCase = {
  readonly cases: readonly Case[];
  readonly steps: (way: Way) => readonly DraftStep[];
  /** The step with the number. */
  readonly id: string;
};

// `combineStat("Speed", "HARMONICMEAN")`.
const bothHands = (way: Way, use: Use): readonly DraftStep[] => {
  const { actor, passes } = way;
  const each = passes.flatMap((pass) => ofHand(pass, usesOf(pass, use)));
  const once = [...new Map(each.map((one) => [one.id, one])).values()];
  if (passes.length === 1) {
    return once;
  }
  return [
    {
      ...{ id: `${actor} speed`, output: outputOf(actor, 'Speed'), joined: 'quotient' },
      label: 'Uses per second, both hands in turn',
      terms: [constant('both hands', 2), step('time of both', `${actor} time of both`)],
    },
    {
      ...{ id: `${actor} time of both`, output: null, joined: 'sum' },
      label: 'Time of an attack with each hand',
      terms: passes.map(({ set, id }) =>
        step(set === 'main-hand' ? 'main hand' : 'off hand', `${id} time of one`),
      ),
    },
    ...passes.flatMap((pass) =>
      ofHand(pass, [
        {
          ...{ id: idOf(pass, 'time of one'), output: null, label: 'Time between its attacks' },
          ...{ joined: 'quotient' },
          terms: [constant('one second', 1), step('speed', idOf(pass, 'speed'))],
        },
      ]),
    ),
    ...once,
  ];
};

const speedIdOf = ({ actor, passes }: Way): string => {
  const [first] = passes;
  return passes.length > 1 || first === undefined ? `${actor} speed` : idOf(first, 'speed');
};

/** The uses per second of a way to use a skill: a triggered one by its rate, else by the time of one use. */
export const speedCases = (way: Way): readonly SpeedCase[] => {
  const { actor } = way;
  const id = speedIdOf(way);
  const plain = [false, true].flatMap((isCooled) =>
    (['own', 'of the totem', 'none'] as const).flatMap((action) =>
      (way.passes[0]?.set === 'skill'
        ? (['of its own', 'of the skill'] as const)
        : (['of the skill'] as const)
      ).map((base): SpeedCase => ({
        id,
        cases: [
          (isCooled ? on : off)(heldOutput(actor, 'Cooldown')),
          (action === 'own' ? on : off)(flagOf(actor, 'selfCast')),
          ...(action === 'own' ? [] : [(action === 'none' ? off : on)(flagOf(actor, 'totem'))]),
          ...(way.passes[0]?.set === 'skill'
            ? [(base === 'of its own' ? on : off)(dataOf(actor, 'castTimeOverride'))]
            : []),
        ],
        steps: (each) => bothHands(each, { cooldown: isCooled ? 'has one' : 'none', action, base }),
      })),
    ),
  );
  return [
    {
      id: `${actor} speed by trigger`,
      cases: [on(dataOf(actor, 'triggered')), on(dataOf(actor, 'triggerRate'))],
      steps: () => [
        {
          ...{ id: `${actor} speed by trigger`, output: outputOf(actor, 'Speed') },
          ...{ label: 'Uses per second, triggered', joined: 'sum' },
          terms: [held('triggers per second', { actor, of: 'skill-data', path: ['triggerRate'] })],
        },
      ],
    },
    ...plain,
  ];
};
