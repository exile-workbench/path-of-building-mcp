// What a skill of PoE1 deals in one use, per second and over time (S44 "The formulas"), read at the end of `calcs.offence` in `P1:Modules/CalcOffence.lua` at the pin.
import type { FormulaTable } from '../table.ts';
import { critChanceSteps, critMultiplierSteps } from './crit-and-speed.ts';
import { conversionFeeds, DAMAGE_TYPES, hitId, hitSteps } from './damage.ts';
import type { HitKind } from './damage.ts';
import { levelFeeds } from './gem-level.ts';
import { speedCases } from './speed.ts';
import {
  dataOf,
  flagOf,
  heldOutput,
  idOf,
  numberOf,
  off,
  ofHand,
  on,
  shownBy,
  waysOf,
} from './passes.ts';
import type { Pass, Way } from './passes.ts';
import { constant, formula, held, madeOf, output, outputOf, step } from './terms.ts';
import type { Actor, Case, DraftStep, MadeSteps, Part } from './terms.ts';

const onceById = (steps: readonly DraftStep[]): readonly DraftStep[] => [
  ...new Map(steps.map((each) => [each.id, each])).values(),
];

const KINDS = ['not-critical', 'critical'] as const satisfies readonly HitKind[];

// "Calculate average damage and final DPS": hits and critical ones by the chance, then the chance to hit.
const averageSteps = (pass: Pass): readonly DraftStep[] => {
  const hit = idOf(pass, 'average hit');
  return [
    {
      ...{ id: idOf(pass, 'average damage'), label: 'Damage of one use' },
      output: shownBy(pass, 'AverageDamage'),
      ...{
        joined: 'product',
        heldIn: numberOf(pass, 'damage of one use', { name: 'AverageDamage' }),
      },
      terms: [
        step('average hit', hit),
        numberOf(pass, 'chance to hit', { name: 'HitChance', use: 'share' }),
      ],
    },
    {
      ...{ id: hit, output: null, label: 'Average hit', joined: 'sum' },
      heldIn: numberOf(pass, 'average hit', { name: 'AverageHit' }),
      terms: [step('hits', `${hit} not-critical`), step('critical hits', `${hit} critical`)],
    },
    ...KINDS.flatMap((kind): readonly DraftStep[] => {
      const label = kind === 'critical' ? 'critical hits' : 'hits that are not critical';
      return [
        {
          ...{ id: `${hit} ${kind}`, output: null, label: `Share of ${label}`, joined: 'product' },
          terms: [
            step(`all kinds of damage of ${label}`, `${hit} ${kind} all`),
            kind === 'critical'
              ? step('chance of a critical hit', idOf(pass, 'crit'), 'share')
              : step('chance of a hit that is not critical', idOf(pass, 'crit'), 'rest'),
          ],
        },
        {
          ...{ id: `${hit} ${kind} all`, output: null, joined: 'sum' },
          label: `All kinds of damage of ${label}`,
          terms: DAMAGE_TYPES.map((type) =>
            step(`${type.toLowerCase()} damage`, hitId(pass, kind, type)),
          ),
        },
        ...DAMAGE_TYPES.flatMap((type) => hitSteps(pass, kind, type)),
      ];
    }),
  ];
};

const usedId = ({ actor, passes: [first, ...rest] }: Way): string =>
  first === undefined || rest.length > 0
    ? `${actor} average damage`
    : idOf(first, 'average damage');

type Hands = 'at once' | 'in turn';

// `combineStat("AverageDamage", "DPS")`: both hands of one use, or the half of them when they take turns.
const bothHands = (way: Way, hands: Hands): readonly DraftStep[] => {
  const { actor, passes } = way;
  return [
    {
      ...{ id: usedId(way), output: outputOf(actor, 'AverageDamage'), joined: 'product' },
      label: 'Damage of one use, both hands',
      terms: [
        step('both hands', `${actor} damage of both`),
        constant(
          hands === 'at once' ? 'both at once' : 'they take turns',
          hands === 'at once' ? 1 : 0.5,
        ),
      ],
    },
    {
      ...{ id: `${actor} damage of both`, output: null, joined: 'sum' },
      label: 'Damage of both hands',
      terms: passes.map((pass) =>
        step(pass.set === 'main-hand' ? 'main hand' : 'off hand', idOf(pass, 'average damage')),
      ),
    },
  ];
};

const usedSteps = (way: Way, hands: Hands): readonly DraftStep[] => {
  const { passes } = way;
  return onceById([
    ...(passes.length === 1 ? [] : bothHands(way, hands)),
    ...passes.flatMap((pass) => ofHand(pass, averageSteps(pass))),
    ...critChanceSteps(way),
    ...critMultiplierSteps(way),
  ]);
};

const totalStep = (way: Way, rate: Part): DraftStep => ({
  ...{ id: `${way.actor} total`, output: outputOf(way.actor, 'TotalDPS'), joined: 'product' },
  label: 'Hit damage per second',
  terms: [
    step('damage of one use', usedId(way)),
    rate,
    held(
      'multiplier of the skill',
      { actor: way.actor, of: 'skill-data', path: ['dpsMultiplier'] },
      { absent: 1 },
    ),
    output('uses at the same time', outputOf(way.actor, 'QuantityMultiplier'), { absent: 1 }),
  ],
});

type Rated = { readonly steps: MadeSteps; readonly cases: readonly Case[] };

// `globalOutput.HitSpeed or globalOutput.Speed`.
const ratedWays = (way: Way): readonly Rated[] => {
  const { actor } = way;
  const hits = output('hits per second', outputOf(actor, 'HitSpeed'));
  const hasHits = heldOutput(actor, 'HitSpeed');
  return [
    { steps: madeOf([totalStep(way, hits)]), cases: [on(hasHits)] },
    ...speedCases(way).map(({ id, steps, cases }) => ({
      steps: madeOf([totalStep(way, step('uses per second', id)), ...steps(way)]),
      cases: [off(hasHits), ...cases],
    })),
  ];
};

// "Calculate combined DPS estimate": PoB shows some skills as the damage of one use, and adds no damage over time then (E10).
const combinedSteps = (
  actor: Actor,
  base: Part,
  shows: 'one use' | 'per second',
): readonly DraftStep[] => {
  const named = (name: string): string => outputOf(actor, name);
  return [
    {
      ...{ id: `${actor} combined`, output: named('CombinedDPS'), joined: 'product' },
      label: shows === 'one use' ? 'Everything in one use' : 'Everything per second',
      terms: [
        step('all its damage', `${actor} combined sum`),
        output('culling', named('CullMultiplier')),
        output("the enemy's reserved life", named('ReservationDpsMultiplier')),
      ],
    },
    {
      ...{ id: `${actor} combined sum`, output: null, label: 'All its damage', joined: 'sum' },
      terms: [
        base,
        output('impales', named('ImpaleDPS'), { absent: 0 }),
        output('mirages', named('MirageDPS'), { absent: 0 }),
        ...(shows === 'one use'
          ? []
          : [output('damage over time', named('TotalDotDPS'), { absent: 0 })]),
      ],
    },
  ];
};

const hitFormulas = (way: Way): FormulaTable => {
  const { actor, passes } = way;
  const named = (name: string): string => outputOf(actor, name);
  const hits = [...way.cases, on(flagOf(actor, 'hit'))];
  const feeds = [...passes.flatMap(conversionFeeds), ...levelFeeds()];
  const handed: readonly (readonly [Hands, readonly Case[]])[] =
    passes.length === 1
      ? [['in turn', hits]]
      : [
          ['at once', [...hits, on(dataOf(actor, 'doubleHitsWhenDualWielding'))]],
          ['in turn', [...hits, off(dataOf(actor, 'doubleHitsWhenDualWielding'))]],
        ];
  const spells = passes.filter(({ set }) => set === 'skill');
  return [
    ...spells.flatMap((pass) => [
      ...DAMAGE_TYPES.flatMap((type) =>
        KINDS.map((kind) =>
          formula(
            [named(`${type}${kind === 'critical' ? 'Crit' : 'Hit'}Average`)],
            onceById([...hitSteps(pass, kind, type), ...critMultiplierSteps(way)]),
            { cases: hits, feeds },
          ),
        ),
      ),
      formula([named('AverageHit')], usedSteps(way, 'in turn'), { cases: hits, feeds }),
    ]),
    ...handed.flatMap(([hands, cases]) => {
      const used = madeOf(usedSteps(way, hands));
      const rated = ratedWays(way);
      const total = step('hit damage per second', `${actor} total`);
      const perSecond = [...cases, off(dataOf(actor, 'showAverage'))];
      return [
        formula([named('AverageDamage')], [], { cases, feeds, on: [used] }),
        ...rated.map((each) =>
          formula([named('TotalDPS')], [], {
            cases: [...cases, ...each.cases],
            ...{ feeds, on: [each.steps, used] },
          }),
        ),
        formula(
          [named('CombinedDPS')],
          combinedSteps(actor, step('damage of one use', usedId(way)), 'one use'),
          { cases: [...cases, on(dataOf(actor, 'showAverage'))], feeds, on: [used] },
        ),
        ...rated.map((each) =>
          formula([named('CombinedDPS')], combinedSteps(actor, total, 'per second'), {
            cases: [...perSecond, ...each.cases],
            feeds,
            on: [each.steps, used],
          }),
        ),
      ];
    }),
  ];
};

// `skillFlags.hit` is off: the hits are 0 whatever the lines are.
const noHitFormulas = (actor: Actor): FormulaTable => {
  const named = (name: string): string => outputOf(actor, name);
  const cases = [off(flagOf(actor, 'hit'))];
  const nothing = constant('the skill does not hit', 0);
  const names = [
    ...DAMAGE_TYPES.flatMap((type) => [`${type}HitAverage`, `${type}CritAverage`]),
    ...['AverageHit', 'AverageDamage', 'TotalDPS'],
  ];
  return [
    ...names.map((name) =>
      formula(
        [named(name)],
        [
          {
            ...{ id: name, output: named(name), label: 'Hit damage', joined: 'sum' },
            terms: [nothing],
          },
        ],
        { cases },
      ),
    ),
    ...(['one use', 'per second'] as const).map((shows) =>
      formula([named('CombinedDPS')], combinedSteps(actor, nothing, shows), {
        cases: [...cases, (shows === 'one use' ? on : off)(dataOf(actor, 'showAverage'))],
        feeds: levelFeeds(),
      }),
    ),
  ];
};

// `local TotalDotDPS`: an ailment by all its stacks where PoB has that sum, of two grounds the stronger one.
const overTime = (actor: Actor, ignites: 'TotalIgniteDPS' | 'IgniteDPS'): FormulaTable[number] => {
  const named = (name: string): string => outputOf(actor, name);
  const of = (label: string, name: string): Part => output(label, named(name), { absent: 0 });
  const ground = (label: string, name: string): DraftStep => ({
    ...{ id: `${actor} ${name}`, output: null, label, joined: 'highest' },
    terms: [of('of the skill', `${name}DPS`), of('of its mirage', `Mirage${name}DPS`)],
  });
  const grounds = [
    ground('Damage of caustic ground', 'CausticGround'),
    ground('Damage of burning ground', 'BurningGround'),
  ];
  return formula(
    [named('TotalDotDPS')],
    [
      {
        ...{ id: `${actor} over time`, output: named('TotalDotDPS'), joined: 'sum' },
        label: 'Damage over time per second',
        terms: [
          of('of the skill', 'TotalDot'),
          of('poison', 'TotalPoisonDPS'),
          of('ignite', ignites),
          of('bleeding', 'BleedDPS'),
          of('corrupting blood', 'CorruptingBloodDPS'),
          of('decay', 'DecayDPS'),
          ...grounds.map(({ id, label }) => step(label, id)),
        ],
        cap: held('the most damage over time there is', {
          ...{ actor, of: 'constants', path: ['DotDpsCap'] },
        }),
      },
      ...grounds,
    ],
    {
      cases: [(ignites === 'TotalIgniteDPS' ? on : off)(heldOutput(actor, 'TotalIgniteDPS'))],
      feeds: levelFeeds(),
    },
  );
};

export const damageFormulas = (): FormulaTable =>
  (['character', 'minion'] as const).flatMap((actor) => [
    ...noHitFormulas(actor),
    ...waysOf(actor).flatMap(hitFormulas),
    overTime(actor, 'TotalIgniteDPS'),
    overTime(actor, 'IgniteDPS'),
  ]);
