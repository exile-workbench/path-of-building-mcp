// The formulas of PoE2 for resistances, armour, evasion, energy shield, ward, movement speed and the effective pool, as PoB counts them.
import type { ModifierType } from '../../engine/explain-request.ts';
import type { FormulaTable, TableFormula } from '../table.ts';
import {
  CHARACTER,
  formulaOf,
  group,
  linesOf,
  number,
  output,
  restOf,
  step,
  value,
  valueOf,
  type Case,
  type From,
  type Part,
  type StepOf,
} from './parts-of-formula.ts';

const lines = (type: ModifierType, label: string, ...names: readonly string[]) =>
  linesOf(CHARACTER, type, { label, names });

/** `calcs.resistances` (vendor/pob2/src/Modules/CalcDefence.lua). `<type>ResistTotal` is the sum cut to a whole number. */
const resistance = (type: 'Fire' | 'Cold' | 'Lightning' | 'Chaos'): TableFormula => {
  const word = `${type.toLowerCase()} resistance`;
  const names = [`${type}Resist`, ...(type === 'Chaos' ? [] : ['ElementalResist'])];
  const whole = { how: 'cut', digits: 0 } as const;
  return formulaOf({
    outputs: [`${type}Resist`, `${type}ResistTotal`],
    steps: [
      {
        ...{ id: 'resistance', output: `${type}Resist`, label: word, joined: 'sum' },
        terms: [step('total')],
        cap: step('maximum'),
        least: value(valueOf('constants', 'ResistFloor'), `the least ${word}`),
      },
      {
        ...{ id: 'total', output: `${type}ResistTotal`, label: `${word} before the cap` },
        ...{ joined: 'product', round: whole },
        terms: [group(lines('BASE', word, ...names)), step('raised')],
        fixed: [{ lines: lines('OVERRIDE', `${word} set to a number`, `${type}Resist`), to: null }],
      },
      {
        ...{ id: 'raised', label: `increases of ${word}`, joined: 'product' },
        terms: [group(lines('INC', word, ...names)), group(lines('MORE', word, ...names))],
        least: number('never below 0', 0),
      },
      {
        ...{ id: 'maximum', label: `maximum ${word}`, joined: 'lowest', round: whole },
        terms: [
          group(lines('BASE', `maximum ${word}`, ...names.map((name) => `${name}Max`))),
          value(valueOf('constants', 'MaxResistCap'), 'the highest maximum of the game'),
        ],
        fixed: [
          {
            lines: lines('OVERRIDE', `maximum ${word} set to a number`, `${type}ResistMax`),
            to: null,
          },
        ],
      },
    ],
  });
};

const SLOTS = ['Helmet', 'Gloves', 'Boots', 'Body Armour', 'Weapon 2', 'Weapon 3'] as const;
type Place = (typeof SLOTS)[number] | 'global';
type Resource = 'Armour' | 'Evasion' | 'EnergyShield' | 'Ward' | 'Life' | 'Mana';

const WORDS = {
  ...{ Armour: 'armour', Evasion: 'evasion', EnergyShield: 'energy shield', Ward: 'ward' },
  ...{ Life: 'life', Mana: 'mana' },
} as const satisfies Readonly<Record<Resource, string>>;

// PoB's order of the names, `resourceList` of vendor/pob2/src/Modules/CalcDefence.lua: the rounding of "more" follows it.
const NAMES = {
  Armour: ['Armour', 'ArmourAndEvasion', 'Defences'],
  Evasion: ['Evasion', 'ArmourAndEvasion', 'Defences'],
  EnergyShield: ['EnergyShield', 'Defences'],
  Ward: ['Ward', 'Defences'],
  Life: ['Life'],
  Mana: ['Mana'],
} as const satisfies Readonly<Record<Resource, readonly string[]>>;

/** What a place gives of a resource before any conversion, on its own. */
const own = (resource: Resource, place: Place): Part =>
  place === 'global'
    ? step(`own ${resource}`)
    : value(valueOf('armour', place, resource), `${WORDS[resource]} of the ${place}`, {
        absent: 0,
      });

/** The flat one that stands on no piece. An `OVERRIDE` takes its place. */
const ownGlobal = (resource: Resource): StepOf => ({
  ...{ id: `own ${resource}`, label: `flat ${WORDS[resource]} from no piece`, joined: 'sum' },
  terms: [group(lines('BASE', `${WORDS[resource]} from no piece`, ...NAMES[resource]))],
  fixed: [
    {
      lines: lines('OVERRIDE', `${WORDS[resource]} set to a number`, ...NAMES[resource]),
      to: null,
    },
  ],
});

/** How many percent of one go to the other: what is converted, at most all, and what is gained beside it. */
const rateStep = (from: Resource, to: Resource): StepOf => ({
  ...{ id: `${from} to ${to}`, label: `share of ${WORDS[from]} that is given to ${WORDS[to]}` },
  joined: 'sum',
  terms: [
    step(`${from} turned to ${to}`),
    group(lines('BASE', `${WORDS[from]} gained as ${WORDS[to]}`, `${from}GainAs${to}`)),
  ],
});
const turnedStep = (from: Resource, to: Resource): StepOf => ({
  ...{ id: `${from} turned to ${to}`, label: `share of ${WORDS[from]} turned into ${WORDS[to]}` },
  joined: 'sum',
  terms: [
    group(lines('BASE', `${WORDS[from]} converted to ${WORDS[to]}`, `${from}ConvertTo${to}`)),
  ],
  cap: number('all of it', 100),
});

/**
 * Which resource can become which, as PoB's parser makes the modifiers: no other pair has a line. PoB goes through them
 * in its own order, so evasion is given to armour with what it got of armour itself.
 */
const FLOWS = {
  Armour: { turns: 'Evasion', from: ['Evasion'], pools: ['Life', 'Mana'] },
  Evasion: { turns: 'Armour', from: ['Armour'], pools: [] },
  EnergyShield: { turns: 'Mana', from: [], pools: ['Life', 'Mana'] },
  Ward: { turns: null, from: [], pools: ['Life'] },
} as const satisfies Readonly<
  Record<
    'Armour' | 'Evasion' | 'EnergyShield' | 'Ward',
    {
      readonly turns: Resource | null;
      readonly from: readonly Resource[];
      readonly pools: readonly Resource[];
    }
  >
>;
type Defence = keyof typeof FLOWS;

const given = (from: Resource, to: Resource, place: Place): StepOf => ({
  ...{ id: `${from} as ${to} ${place}`, joined: 'product' },
  label: `${WORDS[from]} given to ${WORDS[to]}, ${place}`,
  terms: [
    from === 'Evasion' ? step(`gross ${from} ${place}`) : own(from, place),
    step(`${from} to ${to}`, 'share'),
  ],
});

/** Evasion gets its share of armour before it is converted itself. */
const grossEvasion = (place: Place): readonly StepOf[] => [
  {
    ...{ id: `gross Evasion ${place}`, label: `evasion before it is given, ${place}` },
    joined: 'sum',
    terms: [own('Evasion', place), step(`Armour as Evasion ${place}`)],
  },
  given('Armour', 'Evasion', place),
];

/** The flat amount of one place after the conversions, with the steps under it. */
const baseSteps = (defence: Defence, place: Place): readonly StepOf[] => {
  const { turns, pools } = FLOWS[defence];
  const word = WORDS[defence];
  const isEvasion = defence === 'Evasion';
  const left = isEvasion ? step(`gross Evasion ${place}`) : own(defence, place);
  const givers = [
    ...(defence === 'Armour' ? ['Evasion'] : []),
    ...(place === 'global' ? pools : []),
  ];
  return [
    {
      ...{ id: `base ${place}`, label: `flat ${word}, ${place}`, joined: 'sum' },
      terms: [
        step(`kept ${place}`),
        ...givers.map((other) => step(`${other} as ${defence} ${place}`)),
      ],
    },
    {
      ...{ id: `kept ${place}`, joined: 'product' },
      label: `${word} that is not converted, ${place}`,
      terms: [
        left,
        ...(turns === null
          ? []
          : [restOf(`${defence} turned to ${turns}`, `share of ${word} that stays`)]),
      ],
    },
    ...(defence === 'Armour' ? [given('Evasion', 'Armour', place)] : []),
    ...(isEvasion || defence === 'Armour' ? grossEvasion(place) : []),
  ];
};

/** Life and mana are given as whole numbers. Mana holds what energy shield was turned into before. */
const poolSteps = (defence: Defence): readonly StepOf[] =>
  FLOWS[defence].pools.map((pool) => ({
    ...{ id: `${pool} as ${defence} global`, joined: 'product' },
    label: `${WORDS[pool]} given to ${WORDS[defence]}`,
    terms: [
      step(pool === 'Mana' ? 'gross Mana' : `own ${pool}`),
      step(`${pool} to ${defence}`, 'share'),
    ],
    round: { how: 'nearest', digits: 0 },
  }));

const grossMana = (): readonly StepOf[] => [
  {
    ...{ id: 'gross Mana', label: 'flat mana before it is given', joined: 'sum' },
    terms: [step('own Mana'), step('shield as Mana')],
  },
  {
    ...{ id: 'shield as Mana', label: 'energy shield given to mana', joined: 'product' },
    terms: [step('whole shield'), step('EnergyShield to Mana', 'share')],
  },
  {
    ...{ id: 'whole shield', label: 'flat energy shield of all places', joined: 'sum' },
    terms: [...SLOTS, 'global' as const].map((place) => own('EnergyShield', place)),
  },
  ownGlobal('Mana'),
  rateStep('EnergyShield', 'Mana'),
  turnedStep('EnergyShield', 'Mana'),
];

const placeFrom = (place: Place): From =>
  place === 'global' ? CHARACTER : { store: 'character', under: { set: 'slot', slot: place } };

type Rules = {
  readonly defence: Defence;
  /** Names whose increases count for it too. */
  readonly also?: readonly string[];
  /** The body armour gives twice as much of it. */
  readonly isBodyDouble?: boolean;
};

const placeSteps = ({ defence, also = [], isBodyDouble }: Rules): readonly StepOf[] =>
  [...SLOTS, 'global' as const].flatMap((place) => {
    const word = WORDS[defence];
    const placed = (type: 'INC' | 'MORE', names: readonly string[]): Part =>
      group(linesOf(placeFrom(place), type, { label: `${word}, ${place}`, names }));
    const increased: StepOf = {
      ...{ id: `increased ${place}`, label: `increases of ${word}, ${place}`, joined: 'sum' },
      terms: [
        placed('INC', NAMES[defence]),
        ...(also.length === 0
          ? []
          : [
              group(
                linesOf(placeFrom(place), 'INC', {
                  label: `${also.join(', ')}, ${place}`,
                  names: also,
                }),
                'share',
              ),
            ]),
      ],
    };
    return [
      {
        ...{ id: place, label: `${word}, ${place}`, joined: 'product' },
        terms: [
          step(`base ${place}`),
          ...(isBodyDouble === true && place === 'Body Armour'
            ? [number('the rule doubles it', 2)]
            : []),
          ...(also.length === 0 ? increased.terms : [step(increased.id)]),
          placed('MORE', NAMES[defence]),
        ],
      } as const,
      ...(also.length === 0 ? [] : [increased]),
      ...baseSteps(defence, place),
    ];
  });

const uniqueSteps = (steps: readonly StepOf[]): readonly StepOf[] => [
  ...new Map(steps.map((each) => [each.id, each])).values(),
];

/** "Primary defences" of `calcs.defence` (vendor/pob2/src/Modules/CalcDefence.lua): each piece and what stands on no piece, each with its own increases. */
const defenceFormula = (rules: Rules, when: readonly Case[] = []): TableFormula => {
  const { defence } = rules;
  const { turns, from, pools } = FLOWS[defence];
  const word = WORDS[defence];
  const givers = [...from, ...pools];
  const isShield = defence === 'EnergyShield';
  const noShield = lines('FLAG', 'the rule that there is no energy shield', 'CannotHaveES');
  return formulaOf({
    outputs: [defence],
    when,
    steps: uniqueSteps([
      {
        ...{ id: 'defence', output: defence, label: word, joined: 'sum' },
        terms: [...SLOTS, 'global'].map((place) => step(place)),
        round: { how: 'nearest', digits: 0 },
        least: number(`the least ${word}`, 0),
        ...(isShield
          ? {
              fixed: [
                { lines: noShield, to: 0 },
                { lines: lines('OVERRIDE', `${word} set to a number`, defence), to: null },
              ],
            }
          : {}),
      },
      ...placeSteps(rules),
      ownGlobal(defence),
      ...givers.flatMap((giver) => [
        ownGlobal(giver),
        rateStep(giver, defence),
        turnedStep(giver, defence),
      ]),
      ...(from.some((giver) => giver === 'Evasion')
        ? [ownGlobal('Armour'), rateStep('Armour', 'Evasion')]
        : []),
      ...(turns === null ? [] : [turnedStep(defence, turns)]),
      ...poolSteps(defence),
      ...(pools.some((pool) => pool === 'Mana') ? [ownGlobal('EnergyShield'), ...grossMana()] : []),
    ]),
  });
};

const wardFormulas = (): FormulaTable => {
  const shield = lines('FLAG', 'increases of energy shield count for ward', 'EnergyShieldToWard');
  const double = lines(
    'FLAG',
    'the body armour gives twice its defences',
    'DoubleBodyArmourDefence',
  );
  return [true, false].flatMap((isShield) =>
    [true, false].map((isBodyDouble) =>
      defenceFormula(
        { defence: 'Ward', isBodyDouble, ...(isShield ? { also: ['EnergyShield'] } : {}) },
        [
          { lines: shield, holds: isShield },
          { lines: double, holds: isBodyDouble },
        ],
      ),
    ),
  );
};

/** "Miscellaneous: move speed" of `calcs.defence` (vendor/pob2/src/Modules/CalcDefence.lua). */
const movement = (): TableFormula => {
  const word = 'movement speed';
  const digits = { how: 'nearest', digits: 3 } as const;
  return formulaOf({
    outputs: ['MovementSpeedMod', 'EffectiveMovementSpeedMod'],
    steps: [
      {
        ...{ id: 'effective', output: 'EffectiveMovementSpeedMod', joined: 'product' },
        ...{ label: `${word} with the action speed`, round: digits },
        terms: [step('speed'), output('ActionSpeedMod', 'action speed')],
      },
      {
        ...{ id: 'speed', output: 'MovementSpeedMod', label: word, joined: 'product' },
        terms: [
          step('base'),
          ...(['INC', 'MORE'] as const).map((type) => group(lines(type, word, 'MovementSpeed'))),
        ],
        round: digits,
        fixed: [{ lines: lines('OVERRIDE', `${word} set to a number`, 'MovementSpeed'), to: null }],
        least: step('least'),
      },
      {
        ...{ id: 'base', label: `base ${word}`, joined: 'sum' },
        terms: [number('the character', 1), group(lines('BASE', word, 'MovementSpeed'))],
      },
      {
        ...{ id: 'least', label: `the least ${word}`, joined: 'sum' },
        terms: [number('none', 0)],
        fixed: [
          { lines: lines('FLAG', 'never below the base', 'MovementSpeedCannotBeBelowBase'), to: 1 },
        ],
      },
    ],
  });
};

/** "effective hit pool" of `calcs.buildDefenceEstimations` (vendor/pob2/src/Modules/CalcDefence.lua): the number of hits is asked by its own name. */
const effectivePool = (): TableFormula =>
  formulaOf({
    outputs: ['TotalEHP'],
    steps: [
      {
        ...{ id: 'pool', output: 'TotalEHP', label: 'effective hit pool', joined: 'product' },
        terms: [
          output('TotalNumberOfHits', 'hits the character survives'),
          output('totalEnemyDamageIn', 'damage of one hit of the enemy'),
        ],
      },
    ],
  });

export const defenceFormulas = (): FormulaTable => [
  ...(['Fire', 'Cold', 'Lightning', 'Chaos'] as const).map(resistance),
  ...(['Armour', 'Evasion', 'EnergyShield'] as const).map((defence) => defenceFormula({ defence })),
  ...wardFormulas(),
  movement(),
  effectivePool(),
];
