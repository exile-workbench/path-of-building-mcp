// The damage of one hit of PoE1 from its lines (S44 "The formulas", R9), read in `calcDamage` and `calcs.offence` of `P1:Modules/CalcOffence.lua` at the pin.
import {
  conversionOf,
  enemyInPass,
  idOf,
  numberOf,
  ofEnemy,
  ofPass,
  ofSource,
  textOf,
} from './passes.ts';
import type { Pass } from './passes.ts';
import { constant, divided, group, held, lines, modOf, rule, step } from './terms.ts';
import type { DraftFeed, DraftStep, Part, Scope } from './terms.ts';

/** In the order damage is converted: a kind becomes only one that stands after it (`dmgTypeList`). */
export const DAMAGE_TYPES = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

const isElemental = (type: DamageType): boolean => type !== 'Physical' && type !== 'Chaos';

export type HitKind = 'critical' | 'not-critical';
type End = 'Min' | 'Max';
const ENDS = { Min: 'lowest', Max: 'highest' } as const;

const capital = (text: string): string => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

const word = (type: DamageType): string => type.toLowerCase();

/** PoB's names for damage that was or is all of `types` (`damageStatsForTypes`), in its order. */
const modifierNames = (types: readonly DamageType[]): readonly string[] => [
  'Damage',
  ...DAMAGE_TYPES.filter((type) => types.includes(type) && type !== 'Chaos').map(
    (t) => `${t}Damage`,
  ),
  ...(types.some(isElemental) ? ['ElementalDamage'] : []),
  ...(types.includes('Chaos') ? ['ChaosDamage'] : []),
];

const inWords = (types: readonly DamageType[]): string => `${types.map(word).join(' to ')} damage`;

const baseId = (pass: Pass, type: DamageType, end: End): string =>
  idOf(pass, `${type} ${end} base`);

// "Calculate base hit damage": of the skill or the weapon, and what is added to it.
const baseSteps = (pass: Pass, type: DamageType, end: End): readonly DraftStep[] => {
  const own = ofPass(pass);
  const id = baseId(pass, type, end);
  const label = `${ENDS[end]} ${word(type)} damage`;
  const ofLevel = (name: string, what: string): Part =>
    held(
      what,
      { actor: pass.actor, of: 'skill-effect', path: ['grantedEffectLevel', name] },
      { absent: 1 },
    );
  return [
    {
      ...{ id, output: null, label: `Base ${label}`, joined: 'sum' },
      terms: [step('of the skill or the weapon', `${id} own`), step('added', `${id} added`)],
    },
    {
      ...{ id: `${id} own`, output: null, joined: 'product' },
      label: `Base ${label} of the skill or the weapon`,
      terms: [
        step('of the skill or the weapon', `${id} source`),
        ofLevel('baseMultiplier', 'base damage the skill takes'),
      ],
    },
    {
      ...{ id: `${id} source`, output: null, joined: 'sum' },
      label: `${ENDS[end]} ${word(type)} damage of the skill or the weapon`,
      terms: [
        ofSource(pass, `${label} of the skill or the weapon`, { name: `${type}${end}` }),
        ofSource(pass, `more ${label} of it`, { name: `${type}Bonus${end}` }),
      ],
    },
    {
      ...{ id: `${id} added`, output: null, label: `Added ${label}`, joined: 'product' },
      terms: [
        step('added', `${id} flat`),
        ofLevel('damageEffectiveness', 'added damage the skill takes'),
        ...modOf(own, `added ${word(type)} damage`, [`Added${type}Damage`, 'AddedDamage']),
      ],
    },
    {
      ...{
        id: `${id} flat`,
        output: null,
        label: `Added ${label} before the skill`,
        joined: 'sum',
      },
      terms: [
        lines(group(own, `added ${label}`, { type: 'BASE', names: [`${type}${end}`] })),
        lines(
          group(enemyInPass(pass), `added ${label} the enemy takes`, {
            ...{ type: 'BASE', names: [`Self${type}${end}`] },
          }),
        ),
      ],
    },
  ];
};

const ofKind = (hit: HitKind): string => (hit === 'critical' ? ' of a critical hit' : '');

type Chain = {
  readonly pass: Pass;
  readonly hit: HitKind;
  readonly end: End;
  /** What the damage is in turn, the kind it starts as first. */
  readonly types: readonly [DamageType, ...DamageType[]];
};

const chainId = ({ pass, hit, end, types }: Chain): string =>
  idOf(pass, `${hit} ${end} ${types.join(' to ')}`);

// calcDamage: the base of a kind with the modifiers of all it becomes, and what earlier kinds bring.
const chainSteps = (chain: Chain): readonly DraftStep[] => {
  const { pass, hit, end, types } = chain;
  const [type] = types;
  const own = ofPass(pass, hit);
  const id = chainId(chain);
  const label = `${capital(ENDS[end])} ${inWords(types)}${ofKind(hit)}`;
  const edges = [
    lines(
      group(own, `${ENDS[end]} damage of every kind`, { type: 'MORE', names: [`${end}Damage`] }),
    ),
  ];
  const ofType = modOf(own, `${ENDS[end]} ${word(type)} damage`, [`${end}${type}Damage`]);
  const before = DAMAGE_TYPES.slice(0, DAMAGE_TYPES.indexOf(type));
  const alone: DraftStep = {
    ...{ id: `${id} own`, output: null, label: `${label} of its own base`, joined: 'product' },
    terms: [
      step('base', baseId(pass, type, end)),
      ...modOf(own, inWords(types), modifierNames(types)),
      ...edges,
      ...ofType,
    ],
  };
  const brought = before.map((from) => {
    const source: Chain = { ...chain, types: [from, ...types] };
    return {
      from,
      source,
      edge: {
        ...{ id: `${id} from ${from}`, output: null, joined: 'product' },
        label: `${label} that was ${word(from)} damage`,
        terms: [
          step(`${word(from)} damage`, chainId(source)),
          conversionOf(pass, `share of ${word(from)} damage that is ${word(type)} damage too`, [
            from,
            type,
          ]),
          ...ofType,
        ],
      } as const satisfies DraftStep,
    };
  });
  return [
    {
      ...{ id, output: null, label, joined: 'sum' },
      terms: [
        step('of its own base', alone.id),
        ...brought.map(({ from, edge }) => step(`from ${word(from)} damage`, edge.id)),
      ],
      // Converted damage stays a fraction until it is what it ends as.
      ...(types.length === 1 ? { round: { how: 'nearest', digits: 0 } as const } : {}),
    },
    alone,
    ...brought.flatMap(({ edge, source }) => [edge, ...chainSteps(source)]),
  ];
};

const rawId = (pass: Pass, hit: HitKind, type: DamageType): string =>
  idOf(pass, `${hit} ${type} raw`);
export const hitId = (pass: Pass, hit: HitKind, type: DamageType): string =>
  idOf(pass, `${hit} ${type}`);

const flat = (scope: Scope, label: string, name: string): Part =>
  lines(group(scope, label, { type: 'BASE', names: [name] }));

// The enemy's armour works against the size of the hit, so a critical one is stopped less.
const reductionSteps = (pass: Pass, hit: HitKind): readonly DraftStep[] => {
  const id = idOf(pass, `${hit} reduction`);
  const of = ofKind(hit);
  const [enemy, own] = [ofEnemy(pass), ofPass(pass, hit)];
  return [
    {
      ...{ id: idOf(pass, `${hit} through`), output: null, joined: 'product' },
      label: `Physical damage the enemy lets through${of}`,
      terms: [
        ...modOf(enemyInPass(pass, hit), 'physical damage the enemy takes', [
          ...['DamageTaken', 'PhysicalDamageTaken'],
        ]),
        step('share that the reduction leaves', id, 'rest'),
      ],
    },
    {
      ...{ id, output: null, joined: 'product' },
      label: `The enemy's physical damage reduction${of}`,
      terms: [
        step('reduction', `${id} whole`),
        step('share of it that counts', `${id} ignored`, 'rest'),
      ],
      fixed: [
        rule(own, 'the reduction is ignored', {
          flag: 'IgnoreEnemyPhysicalDamageReduction',
          to: 0,
        }),
      ],
    },
    {
      ...{ id: `${id} ignored`, output: null, joined: 'sum' },
      label: `Share of the reduction that is ignored${of}`,
      terms: [
        flat(
          { ...own, under: { set: 'none' } },
          'reduction that is ignored',
          'PartialIgnoreEnemyPhysicalDamageReduction',
        ),
        flat(own, 'chance to ignore the reduction', 'ChanceToIgnoreEnemyPhysicalDamageReduction'),
      ],
      cap: constant('all of it', 100),
    },
    {
      ...{ id: `${id} whole`, output: null, joined: 'sum' },
      label: `The enemy's physical damage reduction before it is ignored${of}`,
      terms: [
        flat(enemy, 'reduction of the enemy', 'PhysicalDamageReduction'),
        flat(own, 'reduction the skill takes or gives', 'EnemyPhysicalDamageReduction'),
        step('from armour', `${id} by armour`),
      ],
      cap: held('the highest reduction there is', {
        ...{ actor: pass.actor, of: 'constants', path: ['EnemyPhysicalDamageReductionCap'] },
      }),
      least: constant('the least there is', 0),
    },
    ...armourSteps(pass, hit),
  ];
};

const armourSteps = (pass: Pass, hit: HitKind): readonly DraftStep[] => {
  const id = idOf(pass, `${hit} reduction`);
  const of = ofKind(hit);
  const [enemy, own] = [ofEnemy(pass), ofPass(pass, hit)];
  const armour = "the enemy's armour";
  return [
    {
      ...{ id: `${id} by armour`, output: null, joined: 'product' },
      label: `Reduction by the enemy's armour${of}`,
      terms: [step('armour / (armour + 5 x hit)', `${id} share`), constant('in per cent', 100)],
    },
    {
      ...{
        id: `${id} share`,
        output: null,
        label: `Armour / (armour + 5 x hit)${of}`,
        joined: 'quotient',
      },
      terms: [
        step('armour', idOf(pass, 'enemy armour')),
        step('armour + 5 x hit', `${id} against`),
      ],
    },
    {
      ...{ id: `${id} against`, output: null, label: `Armour + 5 x hit${of}`, joined: 'sum' },
      terms: [step('armour', idOf(pass, 'enemy armour')), step('5 x hit', `${id} hit`)],
    },
    {
      ...{ id: `${id} hit`, output: null, label: `5 x hit${of}`, joined: 'product' },
      terms: [
        step('hit', rawId(pass, hit, 'Physical')),
        lines(
          group(own, 'hit as armour sees it', {
            type: 'MORE',
            names: ['CalcArmourAsThoughDealing'],
          }),
        ),
        constant('5', 5),
      ],
    },
    {
      ...{ id: idOf(pass, 'enemy armour'), output: null, label: "The enemy's armour" },
      ...{ joined: 'product', least: constant('the least there is', 0) },
      terms: [flat(enemy, armour, 'Armour'), ...modOf(enemy, armour, ['Armour'])],
    },
  ];
};

/** PoB's figure for what the enemy lets through: its resistance, what pierces it and what it takes more. */
const printedOf = (pass: Pass, type: DamageType): Part =>
  divided(`${word(type)} damage the enemy lets through`, {
    breakdown: textOf(pass, type),
    line: /^x (\d+(?:\.\d+)?) \(effective DPS modifier\)/u,
    silent: 1,
  });

/** The average hit of one kind and all it stands on. Lucky hits are another branch and are listed. */
export const hitSteps = (pass: Pass, hit: HitKind, type: DamageType): readonly DraftStep[] => {
  const name = `${type}${hit === 'critical' ? 'Crit' : 'Hit'}Average`;
  const raw = rawId(pass, hit, type);
  const ends = (['Min', 'Max'] as const).map((end): Chain => ({ pass, hit, end, types: [type] }));
  const isPhysical = type === 'Physical';
  const label = `${type} damage of a ${hit === 'critical' ? 'critical ' : ''}hit`;
  return [
    {
      ...{ id: hitId(pass, hit, type), output: null, label, joined: 'product' },
      heldIn: numberOf(pass, label, { name }),
      terms: [
        step('before the enemy', raw),
        isPhysical
          ? step('what the enemy lets through', idOf(pass, `${hit} through`))
          : printedOf(pass, type),
      ],
    },
    {
      ...{ id: raw, output: null, label: `${label} before the enemy`, joined: 'product' },
      terms: [
        step('lowest and highest', `${raw} both`),
        constant('the half of it', 0.5),
        conversionOf(pass, `share that stays ${word(type)} damage`, [type, 'mult']),
        step('other multipliers', idOf(pass, 'multipliers')),
        ...(hit === 'critical'
          ? [step('critical hit multiplier', idOf(pass, 'crit multiplier'))]
          : []),
      ],
      fixed: [
        rule(ofPass({ ...pass, set: 'skill' }), `it deals no ${word(type)} damage`, {
          ...{ flag: `DealNo${type}`, to: 0 },
        }),
        rule(ofPass({ ...pass, set: 'skill' }), 'it deals no damage', {
          flag: 'DealNoDamage',
          to: 0,
        }),
      ],
    },
    {
      ...{ id: `${raw} both`, output: null, joined: 'sum' },
      label: `${label}, lowest and highest together`,
      terms: ends.map((chain) => step(ENDS[chain.end], chainId(chain))),
    },
    ...ends.flatMap(chainSteps),
    ...DAMAGE_TYPES.slice(0, DAMAGE_TYPES.indexOf(type) + 1).flatMap((each) =>
      (['Min', 'Max'] as const).flatMap((end) => baseSteps(pass, each, end)),
    ),
    ...(isPhysical ? reductionSteps(pass, hit) : []),
    multipliers(pass),
  ];
};

// `output.allMult`. The most a warcry can give (`Condition:WarcryMaxHit`) is another branch and is listed.
const multipliers = (pass: Pass): DraftStep => ({
  ...{ id: idOf(pass, 'multipliers'), output: null, joined: 'product' },
  label: 'Other multipliers of a hit',
  terms: [
    numberOf(pass, 'double and triple damage', { name: 'ScaledDamageEffect' }),
    numberOf(pass, 'ruthless blows', { name: 'RuthlessBlowHitEffect' }),
    numberOf(pass, 'Fist of War', { name: 'FistOfWarDamageEffect' }),
    numberOf({ ...pass, set: 'skill', isAlone: true }, 'exerted attacks', {
      name: 'OffensiveWarcryEffect',
    }),
  ],
});

/** What turns one kind into another: PoB scales these lines before it uses them, so they only feed (`buildConversionTable`). */
export const conversionFeeds = (pass: Pass): readonly DraftFeed[] =>
  DAMAGE_TYPES.flatMap((from, at) =>
    DAMAGE_TYPES.slice(at + 1).map((to): DraftFeed => {
      const kinds = [from, ...(isElemental(from) ? ['Elemental'] : []), 'NonChaos'];
      return {
        output: `${to}HitAverage`,
        group: group(ofPass(pass), `${word(from)} damage that becomes ${word(to)} damage`, {
          type: 'BASE',
          names: [
            ...kinds.map((kind) => `${kind}DamageConvertTo${to}`),
            `Skill${from}DamageConvertTo${to}`,
            ...kinds.map((kind) => `${kind}DamageGainAs${to}`),
          ],
        }),
      };
    }),
  );
