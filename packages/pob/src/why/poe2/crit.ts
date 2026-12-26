// The formulas of PoE2 for the critical chance and the damage of a critical hit, as PoB counts them.
import type { FormulaTable, TableFormula } from '../table.ts';
import {
  ENEMY,
  formulaOf,
  group,
  linesOf,
  number,
  restOf,
  step,
  value,
  valueOf,
  type StepOf,
} from './parts-of-formula.ts';
import {
  combined,
  data,
  HANDS,
  ofBoth,
  passCase,
  passLines,
  passNumber,
  rule,
  sourceOf,
  type Hands,
  type Pass,
} from './skill.ts';

const hundredths = { how: 'nearest', digits: 2 } as const;
const ROLLED_TWICE = 'the critical chance is rolled twice';
const EVERY_HIT = 'every hit counts as a critical one';

/** The better of two rolls counts: 1 - (1 - chance) x (1 - chance), in percent. */
const rolledTwice = (id: string, label: string, once: string): readonly StepOf[] => [
  {
    ...{ id, label, joined: 'product' },
    terms: [number('in percent', 100), restOf(`${id} fails`, 'chance that one roll does not fail')],
  },
  {
    ...{ id: `${id} fails`, label: `${label}: both fail`, joined: 'product' },
    terms: [
      number('in percent', 100),
      restOf(once, 'chance that the first roll fails'),
      restOf(once, 'chance that the second roll fails'),
    ],
  },
];

type Rolls = { readonly isLucky: boolean; readonly isBifurcated: boolean };

/** Where an attack takes its base chance from: the weapon, unless the skill has one of its own. */
type BaseOf = 'weapon' | 'skill';

const word = 'critical chance';

/** The base with its increases and what the enemy adds, rounded as PoB does it. */
const uncappedSteps = (pass: Pass, baseOf: BaseOf): readonly StepOf[] => {
  const lines = passLines(pass);
  const enemy = (type: 'BASE' | 'INC') =>
    group(
      linesOf(ENEMY, type, { label: `${word} against the enemy`, names: ['SelfCritChance'] }),
      'amount',
    );
  return [
    {
      ...{ id: 'uncapped', label: `${word} before the cap`, joined: 'sum', round: hundredths },
      terms: [step('scaled'), enemy('BASE')],
      fixed: [{ lines: lines('OVERRIDE', `${word} set to a number`, 'CritChance'), to: null }],
    },
    {
      ...{ id: 'scaled', label: `${word} with its increases`, joined: 'product' },
      terms: [step('base'), step('increased', 'percent'), group(lines('MORE', word, 'CritChance'))],
    },
    {
      ...{ id: 'base', label: `base ${word}`, joined: 'sum' },
      terms: [step('own base'), group(lines('BASE', word, 'CritChance'))],
    },
    {
      ...{ id: 'own base', label: `${word} of the ${baseOf}`, joined: 'sum' },
      terms: [
        value(
          valueOf(baseOf === 'weapon' ? sourceOf(pass) : 'skill-data', 'CritChance'),
          `${word} of the ${baseOf}`,
          { absent: 0 },
        ),
      ],
      fixed: [
        { lines: lines('OVERRIDE', `base ${word} set to a number`, 'CritChanceBase'), to: null },
      ],
    },
    {
      ...{ id: 'increased', label: `increases of ${word}`, joined: 'sum' },
      terms: [group(lines('INC', word, 'CritChance'), 'amount'), enemy('INC')],
    },
  ];
};

const capStep = (pass: Pass): StepOf => ({
  ...{ id: 'cap', label: `highest ${word}`, joined: 'sum' },
  terms: [group(passLines(pass)('BASE', `highest ${word}`, 'CritChanceCap'))],
  fixed: [
    {
      lines: linesOf({ store: 'skill', under: { set: 'none' } }, 'OVERRIDE', {
        ...{ label: `highest ${word} set to a number`, names: ['CritChanceCap'] },
      }),
      to: null,
    },
  ],
});

/** "Calculate crit chance" of `calcs.offence` (vendor/pob2/src/Modules/CalcOffence.lua). */
const chanceSteps = (pass: Pass, { isLucky, isBifurcated }: Rolls): readonly StepOf[] => {
  const confirmed = 'confirmed';
  const lucky = isLucky ? 'lucky' : confirmed;
  return [
    {
      ...{ id: 'chance', output: 'CritChance', label: word, joined: 'sum' },
      terms: [step(isBifurcated ? 'bifurcated' : lucky)],
      fixed: [
        {
          lines: passLines(pass)(...(['FLAG', EVERY_HIT, 'InevitableCriticalHits'] as const)),
          to: 100,
        },
      ],
    },
    ...(isBifurcated ? rolledTwice('bifurcated', `${word}, rolled twice`, lucky) : []),
    ...(isLucky ? rolledTwice('lucky', `lucky ${word}`, confirmed) : []),
    {
      ...{ id: confirmed, label: `${word} that hits`, joined: 'product' },
      terms: [
        step('before the hit'),
        passNumber(pass, 'AccuracyHitChance', 'chance to hit by accuracy')({ use: 'share' }),
      ],
    },
    {
      ...{ id: 'before the hit', output: 'PreEffectiveCritChance', joined: 'sum' },
      ...{ label: `${word} before the hit check`, terms: [step('uncapped')] },
      cap: step('cap'),
      least: number(`the least ${word}`, 0),
    },
    capStep(pass),
  ];
};

/** Both hands of an attack: the mean. */
const chanceOfBoth = (): readonly StepOf[] => [
  ...combined({ id: 'chance', label: word, output: 'CritChance' }),
  ...combined({
    ...{ id: 'before the hit', output: 'PreEffectiveCritChance' },
    label: `${word} before the hit check`,
  }),
];

const CHANCES = [
  ['skill', 'skill'],
  ...(['main-hand', 'off-hand', 'both'] as const).flatMap((hands) => [
    [hands, 'skill'] as const,
    [hands, 'weapon'] as const,
  ]),
] as const;

const chances = (): FormulaTable =>
  [true, false].flatMap((isLucky) =>
    [true, false].flatMap((isBifurcated) =>
      CHANCES.map(([hands, baseOf]) => {
        const pass = hands === 'both' ? 'main-hand' : hands;
        const steps = (each: Pass): readonly StepOf[] => [
          ...chanceSteps(each, { isLucky, isBifurcated }),
          ...uncappedSteps(each, baseOf),
        ];
        return formulaOf({
          outputs: ['CritChance', 'PreEffectiveCritChance'],
          when: [
            ...passCase(hands),
            ...(hands === 'skill' ? [] : [data('CritChance', baseOf === 'skill' ? 'on' : 'off')]),
            rule(['the critical chance is lucky', 'CritChanceLucky'], { holds: isLucky, pass }),
            rule([ROLLED_TWICE, 'BifurcateCrit'], { holds: isBifurcated, pass }),
          ],
          steps: hands === 'both' ? [...chanceOfBoth(), ...ofBoth(steps)] : steps(hands),
        });
      }),
    ),
  );

/** "Calculate crit multiplier" of `calcs.offence` (vendor/pob2/src/Modules/CalcOffence.lua). With a chance rolled twice PoB adds a line after it counted, with two weapons that are always critical the second hand adds one the first did not see: those have no formula. */
const multiplierSteps = (pass: Pass): readonly StepOf[] => {
  const bonus = 'critical damage bonus';
  const lines = passLines(pass);
  const enemy = (type: 'BASE' | 'INC') =>
    linesOf(ENEMY, type, { label: `${bonus} against the enemy`, names: ['SelfCritMultiplier'] });
  return [
    {
      ...{ id: 'multiplier', output: 'CritMultiplier', label: 'damage of a critical hit' },
      joined: 'sum',
      terms: [number('the hit itself', 1), step('bonus')],
      fixed: [{ lines: lines('FLAG', 'critical hits have no bonus', 'NoCritMultiplier'), to: 1 }],
    },
    {
      ...{ id: 'bonus', label: `${bonus} on the enemy`, joined: 'product', round: hundredths },
      terms: [step('with the enemy'), group(enemy('INC'))],
      least: number('never below 0', 0),
    },
    {
      ...{ id: 'with the enemy', label: `${bonus} with what the enemy adds`, joined: 'sum' },
      terms: [step('own', 'share'), group(enemy('BASE'), 'share')],
    },
    {
      ...{ id: 'own', label: bonus, joined: 'product' },
      terms: (['BASE', 'INC', 'MORE'] as const).map((type) =>
        group(lines(type, bonus, 'CritMultiplier')),
      ),
      fixed: [
        {
          lines: passLines('skill')('OVERRIDE', `${bonus} set to a number`, 'CritMultiplier'),
          to: null,
        },
      ],
    },
  ];
};

const multiplier = (hands: Hands): TableFormula => {
  const pass = hands === 'both' ? 'main-hand' : hands;
  const shown = {
    id: 'multiplier',
    output: 'CritMultiplier',
    label: 'damage of a critical hit',
  } as const;
  return formulaOf({
    outputs: ['CritMultiplier'],
    when: [
      ...passCase(hands),
      rule([ROLLED_TWICE, 'BifurcateCrit'], { holds: false, pass }),
      ...(hands === 'both'
        ? [rule([EVERY_HIT, 'InevitableCriticalHits'], { holds: false, pass })]
        : []),
    ],
    steps:
      hands === 'both' ? [...combined(shown), ...ofBoth(multiplierSteps)] : multiplierSteps(hands),
  });
};

export const critFormulas = (): FormulaTable => [...chances(), ...HANDS.map(multiplier)];
