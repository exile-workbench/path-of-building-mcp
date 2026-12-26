// The formulas of PoE2 for one damage type of the main skill: its base, conversions and gains, its increases, its mean and what the enemy lets through.
import { group, number, step, value, valueOf, type Part, type StepOf } from './parts-of-formula.ts';
import { enemyLines, passLines, passNumber, shownIn, sourceOf, type Pass } from './skill.ts';

// PoB's order, `dmgTypeList` of vendor/pob2/src/Modules/CalcOffence.lua.
export const TYPES = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'] as const;
type Type = (typeof TYPES)[number];
const ENDS = ['Min', 'Max'] as const;
type End = (typeof ENDS)[number];
type Kind = 'Hit' | 'Crit';

const isElemental = (type: Type): boolean => type !== 'Physical' && type !== 'Chaos';
const END_WORDS = { Min: 'least', Max: 'most' } as const satisfies Readonly<Record<End, string>>;
const wordOf = (type: Type): string => `${type.toLowerCase()} damage`;
const whole = { how: 'nearest', digits: 0 } as const;

/** What an attack with the shield has in place of the damage of a weapon, "setOffHand" of `calcs.offence`. */
const ofTheShield = (type: Type, end: End): readonly Part[] =>
  type === 'Physical' || type === 'Fire' || type === 'Cold'
    ? [
        value(
          valueOf('skill-data', `setOffHand${type}${end}`),
          `${END_WORDS[end]} ${wordOf(type)} by the shield`,
          { absent: 0 },
        ),
      ]
    : [];

/** "Calculate base hit damage" of `calcs.offence`: the weapon's or the skill's own and what is added, times the multiplier of the skill. */
const baseSteps = (pass: Pass, type: Type): readonly StepOf[] => {
  const word = wordOf(type);
  const lines = passLines(pass);
  const enemy = enemyLines(pass);
  const of = sourceOf(pass);
  const source = pass === 'skill' ? 'skill' : 'weapon';
  const factor = [`Added${type}Damage`, 'AddedDamage'] as const;
  return [
    ...ENDS.flatMap((end): readonly StepOf[] => {
      const said = `${END_WORDS[end]} ${word}`;
      return [
        {
          ...{ id: `${type} ${end} base`, label: `${said} before increases`, joined: 'product' },
          terms: [
            step(`${type} ${end} flat`),
            value(
              valueOf('skill-effect', 'grantedEffectLevel', 'baseMultiplier'),
              'multiplier of the skill',
              { absent: 1 },
            ),
          ],
        },
        {
          ...{ id: `${type} ${end} flat`, label: `flat ${said}`, joined: 'sum' },
          terms: [
            value(valueOf(of, `${type}${end}`), `${said} of the ${source}`, { absent: 0 }),
            value(valueOf(of, `${type}Bonus${end}`), `${said} of what explodes`, { absent: 0 }),
            ...(pass === 'off-hand' ? ofTheShield(type, end) : []),
            step(`${type} ${end} added`),
          ],
        },
        {
          ...{ id: `${type} ${end} added`, label: `added ${said}`, joined: 'product' },
          terms: [step(`${type} ${end} added lines`), step(`${type} added factor`)],
        },
        {
          ...{ id: `${type} ${end} added lines`, label: `lines that add ${said}`, joined: 'sum' },
          terms: [
            group(lines('BASE', `${said} added`, `${type}${end}`)),
            group(enemy('BASE', `${said} added by the enemy's state`, `Self${type}${end}`)),
          ],
        },
      ];
    }),
    {
      ...{ id: `${type} added factor`, label: `increases of added ${word}`, joined: 'product' },
      terms: [
        group(lines('INC', `added ${word}`, ...factor)),
        group(lines('MORE', `added ${word}`, ...factor)),
      ],
    },
  ];
};

/** PoB's names of what one type is gained as another by, `activeSkill.gainTable` of `calcs.offence`: those of the character, then those of the skill. */
const gainNames = (from: Type, to: Type): readonly (readonly string[])[] => [
  [
    ...[`DamageAs${to}`, `DamageGainAs${to}`, `${from}DamageAs${to}`, `${from}DamageGainAs${to}`],
    ...(isElemental(from) ? [`ElementalDamageAs${to}`, `ElementalDamageGainAs${to}`] : []),
    ...(from === 'Chaos' ? [] : [`NonChaosDamageAs${to}`, `NonChaosDamageGainAs${to}`]),
  ],
  [
    ...[`SkillDamageGainAs${to}`, `Skill${from}DamageGainAs${to}`],
    ...(isElemental(from) ? [`SkillElementalDamageGainAs${to}`] : []),
    ...(from === 'Chaos' ? [] : [`SkillNonChaosDamageGainAs${to}`]),
  ],
];

/** The share of one type that is gained as another. It does not depend on the hand. */
const gainSteps = (from: Type, to: Type): readonly StepOf[] => {
  const said = `${wordOf(from)} gained as ${wordOf(to)}`;
  const kinds = [' by the character', ' by the skill'] as const;
  return [
    {
      ...{ id: `${from} as ${to}`, label: `share of ${said}`, joined: 'sum' },
      terms: kinds.map((kind) => step(`${from} as ${to}${kind}`)),
    },
    ...gainNames(from, to).map((names, at): StepOf => {
      const label = `${said}${kinds[at] ?? ''}`;
      return {
        ...{ id: `${from} as ${to}${kinds[at] ?? ''}`, label: `share of ${label}`, joined: 'sum' },
        terms: [group(passLines('skill')('BASE', label, ...names))],
        least: number('never below 0', 0),
      };
    }),
  ];
};

/** What one type has before the increases: its own that stays, what is converted to it, then what is gained as it of every type. */
const summedSteps = (pass: Pass, type: Type, end: End): readonly StepOf[] => {
  const said = `${END_WORDS[end]} ${wordOf(type)}`;
  const converted = (from: Type): Part =>
    value(
      valueOf('conversion', from, type),
      `share of ${wordOf(from)} converted to ${wordOf(type)}`,
    );
  const ofAll = (kind: string): readonly Part[] =>
    TYPES.map((from) => step(`${from} ${kind} ${type} ${end}`));
  return [
    {
      ...{
        id: `${type} ${end} summed`,
        label: `${said} with conversions and gains`,
        joined: 'sum',
      },
      ...shownIn(pass, `${type}Summed${end}Base`),
      terms: [step(`${type} ${end} turned`), ...ofAll('gained as')],
    },
    {
      ...{ id: `${type} ${end} turned`, label: `${said} with conversions`, joined: 'sum' },
      terms: [step(`${type} ${end} kept`), ...ofAll('converted to')],
    },
    {
      ...{ id: `${type} ${end} kept`, label: `${said} that is not converted`, joined: 'product' },
      terms: [
        step(`${type} ${end} base`),
        value(
          valueOf('conversion', type, 'mult'),
          `share of ${wordOf(type)} that is not converted`,
        ),
      ],
    },
    ...TYPES.flatMap((from): readonly StepOf[] => [
      {
        ...{ id: `${from} converted to ${type} ${end}`, joined: 'product' },
        label: `${said} converted from ${wordOf(from)}`,
        terms: [step(`${from} ${end} base`), converted(from)],
      },
      {
        ...{ id: `${from} gained as ${type} ${end}`, joined: 'product' },
        label: `${said} gained of ${wordOf(from)}`,
        terms: [step(`${from} ${end} turned`), step(`${from} as ${type}`, 'share')],
      },
    ]),
  ];
};

/** `calcDamage` of vendor/pob2/src/Modules/CalcOffence.lua: both ends with the increases of the type, for a critical hit or another. */
const raisedSteps = (pass: Pass, type: Type, kind: Kind): readonly StepOf[] => {
  const word = wordOf(type);
  const lines = passLines(pass, kind === 'Crit' ? 'critical' : 'not-critical');
  const names = ['Damage', `${type}Damage`, ...(isElemental(type) ? ['ElementalDamage'] : [])];
  return ENDS.map((end) => ({
    ...{ id: `${type} ${kind} ${end}`, joined: 'product', round: whole },
    label: `${END_WORDS[end]} ${word} of ${HIT_WORDS[kind]}`,
    terms: [
      step(`${type} ${end} summed`),
      group(lines('INC', word, ...names)),
      group(lines('MORE', word, ...names)),
      group(lines('MORE', `${END_WORDS[end]} ${word}`, `${end}${type}Damage`)),
    ],
  }));
};

const HIT_WORDS = { Hit: 'a hit', Crit: 'a critical hit' } as const satisfies Readonly<
  Record<Kind, string>
>;

const luckyRules = (type: Type, kind: Kind): readonly string[] => [
  'LuckyHits',
  ...(kind === 'Crit' ? ['CritLucky'] : []),
  ...(kind === 'Hit' && type === 'Lightning' ? ['LightningNoCritLucky'] : []),
  ...(isElemental(type) ? ['ElementalLuckHits'] : []),
];

/** "Calculate hit damage for each damage type" of `calcs.offence`: the mean of both ends, a lucky roll a sixth of the way higher. */
const meanSteps = (type: Type, kind: Kind): readonly StepOf[] => {
  const said = `${wordOf(type)} of ${HIT_WORDS[kind]}`;
  const id = `${type} ${kind}`;
  const lines = passLines('skill');
  return [
    {
      ...{ id: `${id} mean`, label: `mean ${said}`, joined: 'sum' },
      terms: [step(`${id} middle`), step(`${id} luck`)],
    },
    {
      ...{
        id: `${id} middle`,
        label: `middle of the least and the most ${said}`,
        joined: 'product',
      },
      terms: [step(`${id} both`), number('half', 0.5)],
    },
    {
      ...{ id: `${id} both`, label: `least and most ${said}`, joined: 'sum' },
      terms: ENDS.map((end) => step(`${id} ${end}`)),
    },
    {
      ...{ id: `${id} luck`, label: `what lucky rolls add to ${said}`, joined: 'product' },
      terms: [step(`${id} span`), step(`${id} lucky`, 'share'), number('a sixth', 1 / 6)],
    },
    {
      ...{ id: `${id} span`, label: `from the least to the most ${said}`, joined: 'sum' },
      terms: [step(`${id} Max`), step(`${id} minus least`)],
    },
    {
      ...{ id: `${id} minus least`, label: `less the least ${said}`, joined: 'product' },
      terms: [step(`${id} Min`), number('taken off', -1)],
    },
    {
      ...{ id: `${id} lucky`, label: `chance of a lucky roll of ${said}`, joined: 'sum' },
      terms: [
        group(lines('BASE', `lucky ${wordOf(type)}`, `${type}LuckyHitsChance`, 'LuckyHitsChance')),
      ],
      cap: number('always', 100),
      fixed: [{ lines: lines('FLAG', `lucky ${said}`, ...luckyRules(type, kind)), to: 100 }],
    },
  ];
};

/** What the enemy lets through. PoB keeps one `<type>EffMult` for both kinds, and the enemy's armour stops less of a bigger hit, so a physical critical hit takes its own. */
const effect = (pass: Pass, type: Type, kind: Kind): Part => {
  const label = `what the enemy lets through of ${wordOf(type)}`;
  return type === 'Physical' && kind === 'Crit'
    ? step('let through of a critical hit')
    : passNumber(pass, `${type}EffMult`, label)({ absent: 1 });
};

const physicalEffect = (pass: Pass): StepOf => ({
  ...{ id: 'let through of a critical hit', joined: 'quotient' },
  label: 'what the enemy lets through of a physical critical hit',
  terms: [
    passNumber(pass, 'PhysicalCritAverage', 'physical damage the enemy takes of a critical hit')(),
    passNumber(
      pass,
      'PhysicalStoredCritAvg',
      'physical damage of a critical hit before the enemy',
    )(),
  ],
});

/** One type of one kind of hit, down to its lines. */
export const typeSteps = (pass: Pass, type: Type, kind: Kind): readonly StepOf[] => {
  const said = `${wordOf(type)} of ${HIT_WORDS[kind]}`;
  const id = `${type} ${kind}`;
  return [
    {
      ...{ id, label: said, joined: 'product' },
      ...shownIn(pass, `${type}${kind === 'Hit' ? 'Hit' : 'Crit'}Average`),
      terms: [step(`${id} stored`), effect(pass, type, kind)],
    },
    {
      ...{ id: `${id} stored`, label: `${said} before the enemy`, joined: 'product' },
      ...shownIn(pass, `${type}Stored${kind}Avg`),
      terms: [
        step(`${id} mean`),
        passNumber(pass, 'allMult', 'other multipliers of the skill')({ absent: 1 }),
        ...(kind === 'Crit'
          ? [passNumber(pass, 'CritMultiplier', 'damage of a critical hit')()]
          : []),
      ],
      fixed: [
        {
          lines: passLines('skill')(
            'FLAG',
            `the skill deals no ${wordOf(type)}`,
            `DealNo${type}`,
            'DealNoDamage',
          ),
          to: 0,
        },
      ],
    },
    ...meanSteps(type, kind),
    ...raisedSteps(pass, type, kind),
  ];
};

/** What every type stands on: the conversion goes from each to each. */
export const sharedSteps = (pass: Pass): readonly StepOf[] => [
  ...TYPES.flatMap((type) => [
    ...baseSteps(pass, type),
    ...ENDS.flatMap((end) => summedSteps(pass, type, end)),
    ...TYPES.flatMap((to) => gainSteps(type, to)),
  ]),
  physicalEffect(pass),
];
