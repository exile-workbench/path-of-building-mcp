// The critical hits and the uses per second of PoE1 (S44 "The formulas"), read in `calcs.offence` of `P1:Modules/CalcOffence.lua` at the pin.
import type { FormulaTable } from '../table.ts';
import {
  idOf,
  numberOf,
  ofEnemy,
  ofHand,
  ofPass,
  ofSkill,
  ofSource,
  shownBy,
  waysOf,
} from './passes.ts';
import type { Pass, Way } from './passes.ts';
import { speedCases } from './speed.ts';
import { constant, formula, group, lines, outputOf, override, rule, step } from './terms.ts';
import type { DraftStep } from './terms.ts';

const never = (pass: Pass): NonNullable<DraftStep['fixed']>[number] =>
  rule(ofPass(pass), 'no critical hits', { flag: 'NeverCrit', to: 0 });

const CRIT = 'critical hit chance';

const critBase = (pass: Pass): DraftStep => {
  const names = ['CritChance'] as const;
  const isWeapon = pass.set !== 'skill';
  const source = isWeapon
    ? 'critical hit chance of the weapon'
    : 'critical hit chance of the skill';
  return {
    ...{ id: idOf(pass, 'crit base'), output: null, label: 'Base critical hit chance' },
    joined: 'sum',
    terms: [
      isWeapon
        ? step(source, idOf(pass, 'crit of the weapon'))
        : ofSource(pass, source, { name: 'CritChance' }),
      lines(group(ofPass(pass), CRIT, { type: 'BASE', names })),
      lines(
        group(ofEnemy(pass), `${CRIT} against the enemy`, {
          type: 'BASE',
          names: ['SelfCritChance'],
        }),
      ),
    ],
  };
};

const critOfWeapon = (pass: Pass): DraftStep => ({
  ...{ id: idOf(pass, 'crit of the weapon'), output: null, joined: 'sum' },
  label: 'Critical hit chance of the weapon',
  terms: [ofSource(pass, 'critical hit chance of the weapon', { name: 'CritChance' })],
  fixed: [override(ofSkill(pass.actor), 'critical hit chance of weapons', 'WeaponBaseCritChance')],
});

// Rolled twice, and one critical roll is enough.
const luckyChance = (pass: Pass): readonly DraftStep[] => [
  {
    ...{ id: idOf(pass, 'crit lucky'), output: null, joined: 'product' },
    label: 'Critical hit chance of two rolls',
    terms: [
      constant('all hits', 100),
      step('share with a critical roll', idOf(pass, 'crit misses'), 'rest'),
    ],
  },
  {
    ...{ id: idOf(pass, 'crit misses'), output: null, joined: 'product' },
    label: 'Chance that neither roll is critical',
    terms: [
      constant('all hits', 100),
      step('first roll is not critical', idOf(pass, 'crit before the hit'), 'rest'),
      step('second roll is not critical', idOf(pass, 'crit before the hit'), 'rest'),
    ],
  },
];

// "Calculate crit chance". Two critical hits of one roll, critical hits every few uses and the rules that change what
// lucky means are branches no build of the corpus takes: the number differs there and is listed.
const critChance = (pass: Pass): readonly DraftStep[] => {
  const [own, enemy] = [ofPass(pass), ofEnemy(pass)];
  const hits = numberOf(pass, 'chance that the enemy does not evade', {
    ...{ name: 'AccuracyHitChance', use: 'share' },
  });
  const cap = lines(
    group(own, 'highest critical hit chance', { type: 'BASE', names: ['CritChanceCap'] }),
  );
  return [
    {
      ...{ id: idOf(pass, 'crit'), output: shownBy(pass, 'CritChance'), joined: 'product' },
      label: 'Critical hit chance with the chance to hit',
      terms: [step(CRIT, idOf(pass, 'crit before the hit')), hits],
      instead: {
        ...{ joined: 'product', terms: [step('lucky chance', idOf(pass, 'crit lucky')), hits] },
        flag: group(own, 'the critical hit chance is lucky', {
          ...{ type: 'FLAG', names: ['CritChanceLucky'] },
        }),
      },
    },
    ...luckyChance(pass),
    {
      ...{ id: idOf(pass, 'crit before the hit'), joined: 'product', cap },
      ...{ output: shownBy(pass, 'PreEffectiveCritChance'), label: 'Critical hit chance' },
      terms: [
        step('base', idOf(pass, 'crit base')),
        step('increased', idOf(pass, 'crit increased'), 'percent'),
        lines(group(own, CRIT, { type: 'MORE', names: ['CritChance'] })),
        lines(
          group(enemy, `${CRIT} against the enemy`, { type: 'MORE', names: ['SelfCritChance'] }),
        ),
      ],
      round: { how: 'nearest', digits: 2 },
      fixed: [never(pass), override(own, CRIT, 'CritChance')],
    },
    critBase(pass),
    ...(pass.set === 'skill' ? [] : [critOfWeapon(pass)]),
    {
      ...{ id: idOf(pass, 'crit increased'), output: null, joined: 'sum' },
      label: `Increased ${CRIT}`,
      terms: [
        lines(group(own, CRIT, { type: 'INC', names: ['CritChance'] }), 'amount'),
        lines(
          group(enemy, `${CRIT} against the enemy`, { type: 'INC', names: ['SelfCritChance'] }),
          'amount',
        ),
      ],
    },
  ];
};

// "if not output.CritEffect": 1 and the extra damage, which is rounded to whole per cents.
const critMultiplier = (pass: Pass): readonly DraftStep[] => {
  const [own, enemy] = [ofPass(pass), ofEnemy(pass)];
  const label = 'extra damage of critical hits';
  return [
    {
      ...{ id: idOf(pass, 'crit multiplier'), output: shownBy(pass, 'CritMultiplier') },
      ...{ label: 'Critical hit multiplier', joined: 'sum' },
      terms: [constant('the hit itself', 1), step(label, idOf(pass, 'crit extra'))],
      fixed: [
        never(pass),
        rule(own, 'no extra damage of critical hits', { flag: 'NoCritMultiplier', to: 1 }),
      ],
    },
    {
      ...{ id: idOf(pass, 'crit extra'), output: null, joined: 'product' },
      label: 'Extra damage of critical hits',
      terms: [
        step(label, idOf(pass, 'crit extra base')),
        lines(
          group(enemy, `${label} the enemy takes`, { type: 'INC', names: ['SelfCritMultiplier'] }),
        ),
      ],
      round: { how: 'nearest', digits: 2 },
      least: constant('the least there is', 0),
    },
    {
      ...{ id: idOf(pass, 'crit extra base'), output: null, joined: 'sum' },
      label: 'Extra damage of critical hits before the enemy',
      terms: [
        lines(group(own, label, { type: 'BASE', names: ['CritMultiplier'] }), 'share'),
        lines(
          group(enemy, `${label} against the enemy`, {
            type: 'BASE',
            names: ['SelfCritMultiplier'],
          }),
          'share',
        ),
      ],
    },
  ];
};

/** The steps of one number of every pass, and for two hands the one that puts them together (`combineStat`). */
const combined = (
  { actor, passes }: Way,
  ofOne: (pass: Pass) => readonly DraftStep[],
  { name, label, what }: { readonly name: string; readonly label: string; readonly what: string },
): readonly DraftStep[] => {
  const both: DraftStep = {
    ...{ id: `${actor} both ${what}`, output: outputOf(actor, name), label, joined: 'product' },
    terms: [step('both hands', `${actor} sum of ${what}`), constant('the half of it', 0.5)],
  };
  const sum: DraftStep = {
    ...{ id: `${actor} sum of ${what}`, output: null, joined: 'sum' },
    label: `${label}, both hands together`,
    terms: passes.map((pass) =>
      step(pass.set === 'main-hand' ? 'main hand' : 'off hand', idOf(pass, what)),
    ),
  };
  return [
    ...(passes.length === 1 ? [] : [both, sum]),
    ...passes.flatMap((pass) => ofHand(pass, ofOne(pass))),
  ];
};

export const critChanceSteps = (way: Way): readonly DraftStep[] =>
  combined(way, critChance, {
    ...{
      name: 'CritChance',
      label: 'Critical hit chance, the average of both hands',
      what: 'crit',
    },
  });

export const critMultiplierSteps = (way: Way): readonly DraftStep[] =>
  combined(way, critMultiplier, {
    ...{ name: 'CritMultiplier', label: 'Critical hit multiplier, the average of both hands' },
    what: 'crit multiplier',
  });

const beforeTheHit = (way: Way): readonly DraftStep[] =>
  way.passes.length === 1
    ? []
    : combined(way, () => [], {
        ...{ name: 'PreEffectiveCritChance', what: 'crit before the hit' },
        label: 'Critical hit chance before the chance to hit, the average of both hands',
      });

const ofWay = (way: Way): FormulaTable => {
  const { actor, cases } = way;
  const named = (name: string): string => outputOf(actor, name);
  return [
    formula(
      [named('CritChance'), ...(way.passes.length === 1 ? [named('PreEffectiveCritChance')] : [])],
      critChanceSteps(way),
      { cases },
    ),
    ...(way.passes.length === 1
      ? []
      : [
          formula(
            [named('PreEffectiveCritChance')],
            [...beforeTheHit(way), ...way.passes.flatMap((pass) => ofHand(pass, critChance(pass)))],
            { cases },
          ),
        ]),
    formula([named('CritMultiplier')], critMultiplierSteps(way), { cases }),
    ...speedCases(way).map((each) =>
      formula([named('Speed')], each.steps(way), { cases: [...cases, ...each.cases] }),
    ),
  ];
};

export const critAndSpeedFormulas = (): FormulaTable =>
  (['character', 'minion'] as const).flatMap((actor) => waysOf(actor).flatMap(ofWay));
