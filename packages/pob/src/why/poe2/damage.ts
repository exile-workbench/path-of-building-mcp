// The formulas of PoE2 for the damage of the main skill: one use, per second, over time and all together (S44 "The formulas"), as PoB counts them.
import type { FormulaTable, TableFormula } from '../table.ts';
import { levelLines } from './speed.ts';
import { sharedSteps, TYPES, typeSteps } from './damage-type.ts';
import {
  formulaOf,
  output,
  step,
  value,
  valueOf,
  type Case,
  type Part,
  type StepOf,
} from './parts-of-formula.ts';
import {
  combined,
  data,
  flag,
  HANDS,
  ofBoth,
  passCase,
  passNumber,
  rule,
  shownIn,
  type Hands,
  type Pass,
} from './skill.ts';

const hitCase = (hands: Hands): readonly Case[] => [
  ...passCase(hands),
  ...[flag('hit', 'on'), flag('monsterExplode', 'off')],
  // The off hand alone strikes with the shield. With a weapon there PoB lets go of the weapon's damage.
  ...(hands === 'off-hand' ? [{ value: valueOf('weapon-2', 'PhysicalMin'), holds: false }] : []),
  rule(['every gain is cold damage', 'DamageGainIsOnlyCold'], { holds: false }),
];

/** The level of the gem stands in no term: it makes the skill's own damage (R14). */
const feeds = () => levelLines().map((lines) => ({ lines, output: 'GemLevel' }));

/** One number of PoB a type and kind. An attack has them in the hand alone, so nobody can ask for them there. */
const typeFormulas = (): FormulaTable =>
  TYPES.flatMap((type) =>
    (['Hit', 'Crit'] as const).map((kind) =>
      formulaOf({
        outputs: [`${type}${kind}Average`],
        when: hitCase('skill'),
        steps: [...typeSteps('skill', type, kind), ...sharedSteps('skill')],
        feeds: feeds(),
      }),
    ),
  );

/** "Calculate average damage and final DPS" of `calcs.offence`. */
const averageSteps = (pass: Pass): readonly StepOf[] => {
  return [
    {
      ...{ id: 'damage', output: 'AverageDamage', label: 'damage of one use', joined: 'product' },
      terms: [step('hit'), passNumber(pass, 'HitChance', 'chance to hit')({ use: 'share' })],
    },
    {
      ...{ id: 'hit', label: 'damage of one hit', joined: 'sum' },
      ...shownIn(pass, 'AverageHit'),
      terms: [step('from hits'), step('from critical hits')],
    },
    {
      ...{ id: 'from hits', label: 'from hits that are not critical', joined: 'product' },
      terms: [
        step('all hits'),
        passNumber(
          pass,
          'CritChance',
          'chance of a hit that is not critical',
        )({ use: 'rest', ask: 'CritChance' }),
      ],
    },
    {
      ...{ id: 'from critical hits', label: 'from critical hits', joined: 'product' },
      terms: [
        step('all critical hits'),
        passNumber(pass, 'CritChance', 'critical chance')({ use: 'share', ask: 'CritChance' }),
      ],
    },
    {
      ...{ id: 'all hits', label: 'hit of all types', joined: 'sum' },
      terms: TYPES.map((type) => step(`${type} Hit`)),
    },
    {
      ...{ id: 'all critical hits', label: 'critical hit of all types', joined: 'sum' },
      terms: TYPES.map((type) => step(`${type} Crit`)),
    },
    ...TYPES.flatMap((type) => [...typeSteps(pass, type, 'Hit'), ...typeSteps(pass, type, 'Crit')]),
    ...sharedSteps(pass),
  ];
};

/** A skill that hits at its own pace has `HitSpeed`. */
type Rate = 'HitSpeed' | 'Speed';

const perSecond = (pass: Pass, rate: Rate): StepOf => ({
  ...{
    id: 'per second',
    output: 'TotalDPS',
    label: 'damage of hits per second',
    joined: 'product',
  },
  terms: [
    step('damage'),
    output(rate, rate === 'Speed' ? 'uses per second' : 'hits per second'),
    passNumber(pass, 'DpsMultiplier', 'multiplier of the skill for its damage per second')(),
    output('QuantityMultiplier', 'how many of it there are', { absent: 1 }),
  ],
});

/** "Calculate combined DPS estimate" of `calcs.offence`: for a skill PoB shows by one use, that and nothing over time (E10). */
const combinedSteps = (shown: 'one use' | 'per second', hits: Part): readonly StepOf[] => [
  {
    ...{
      id: 'combined',
      output: 'CombinedDPS',
      label: `damage ${shown === 'one use' ? 'of one use' : 'per second'}, all in`,
    },
    joined: 'product',
    terms: [
      step('together'),
      output('CullMultiplier', 'culling strike', { absent: 1 }),
      output('ReservationDpsMultiplier', 'reserved life of the enemy', { absent: 1 }),
    ],
  },
  {
    ...{ id: 'together', label: 'hits with what goes beside them', joined: 'sum' },
    terms: [
      hits,
      output('ImpaleDPS', 'impale', { absent: 0 }),
      ...(shown === 'one use' ? [] : [output('TotalDotDPS', 'damage over time', { absent: 0 })]),
    ],
  },
];

/** The steps down from what one use and one second make, in one pass or in both hands. */
const stepsIn = (
  hands: Hands,
): { readonly average: readonly StepOf[]; readonly second: (rate: Rate) => readonly StepOf[] } =>
  hands === 'both'
    ? {
        average: [
          ...combined({ id: 'damage', output: 'AverageDamage', label: 'damage of one use' }),
          ...ofBoth(averageSteps),
        ],
        second: (rate) => [
          ...combined({
            ...{ id: 'per second', output: 'TotalDPS', label: 'damage of hits per second' },
          }),
          ...ofBoth((pass) => [perSecond(pass, rate)]),
        ],
      }
    : { average: averageSteps(hands), second: (rate) => [perSecond(hands, rate)] };

const hitFormulas = (hands: Hands): FormulaTable => {
  const when = [...hitCase(hands), flag('fakeHit', 'off')];
  const { average, second } = stepsIn(hands);
  return [
    formulaOf({
      outputs: hands === 'skill' ? ['AverageDamage', 'AverageHit'] : ['AverageDamage'],
      ...{ when, steps: average, feeds: feeds() },
    }),
    formulaOf({
      outputs: ['CombinedDPS'],
      ...{
        when: [...when, data('showAverage', 'on')],
        steps: [...combinedSteps('one use', step('damage')), ...average],
        feeds: feeds(),
      },
    }),
    ...(['HitSpeed', 'Speed'] as const).flatMap((rate): readonly TableFormula[] => {
      const steps = [...second(rate), ...average];
      const at = [...when, { value: valueOf('outputs', 'HitSpeed'), holds: rate === 'HitSpeed' }];
      return [
        formulaOf({ outputs: ['TotalDPS'], when: at, steps, feeds: feeds() }),
        formulaOf({
          outputs: ['CombinedDPS'],
          ...{
            when: at,
            steps: [...combinedSteps('per second', step('per second')), ...steps],
            feeds: feeds(),
          },
        }),
      ];
    }),
  ];
};

const AILMENTS = ['Poison', 'Ignite', 'Bleed'] as const;
const GROUNDS = {
  Poison: { name: 'CausticGroundDPS', label: 'caustic ground' },
  Ignite: { name: 'BurningGroundDPS', label: 'burning ground' },
  Bleed: { name: 'CorruptingBloodDPS', label: 'corrupting blood' },
} as const;

/** "TotalDotDPS" of `calcs.offence`: an ailment that stacks counts by its total. Each kind is asked by its own name. */
const overTime = (): FormulaTable =>
  [true, false].flatMap((isPoisonStacked) =>
    [true, false].flatMap((isIgniteStacked) =>
      [true, false].map((isBleedStacked) => {
        const stacked = [isPoisonStacked, isIgniteStacked, isBleedStacked];
        return formulaOf({
          outputs: ['TotalDotDPS'],
          when: AILMENTS.map((ailment, at) => ({
            ...{ value: valueOf('outputs', `Total${ailment}DPS`), holds: stacked[at] === true },
          })),
          steps: [
            {
              ...{ id: 'over time', output: 'TotalDotDPS', label: 'damage over time' },
              joined: 'sum',
              terms: [
                output('TotalDot', 'damage over time of the skill', { absent: 0 }),
                ...AILMENTS.flatMap((ailment, at) => [
                  output(
                    `${stacked[at] === true ? 'Total' : ''}${ailment}DPS`,
                    ailment.toLowerCase(),
                    { absent: 0 },
                  ),
                  output(GROUNDS[ailment].name, GROUNDS[ailment].label, { absent: 0 }),
                ]),
                output('DecayDPS', 'decay', { absent: 0 }),
              ],
              cap: value(valueOf('constants', 'DotDpsCap'), 'the most the game counts'),
            },
          ],
        });
      }),
    ),
  );

/** A skill that does not hit, for example a buff, and one whose hit makes ailments alone: what hits make is 0. */
const withoutHit = (): FormulaTable =>
  [flag('hit', 'off'), flag('fakeHit', 'on')].flatMap((none) => [
    formulaOf({
      outputs: ['CombinedDPS'],
      when: [none, data('showAverage', 'on')],
      steps: combinedSteps('one use', output('AverageDamage', 'damage of one use', { absent: 0 })),
      feeds: feeds(),
    }),
    formulaOf({
      outputs: ['CombinedDPS'],
      when: [none],
      steps: combinedSteps(
        'per second',
        output('TotalDPS', 'damage of hits per second', { absent: 0 }),
      ),
      feeds: feeds(),
    }),
  ]);

export const damageFormulas = (): FormulaTable => [
  ...withoutHit(),
  ...typeFormulas(),
  ...HANDS.flatMap(hitFormulas),
  ...overTime(),
];
