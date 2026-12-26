// What a change moves (S41 R13, R14): the figures a row shows in the order of SC4, the losses with what breaks first, and every output that moved.
import type { Game } from '@exile-workbench/contracts';
import { headlineOf } from '../answers/headline.ts';
import { valueOf, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import { headlineFigures, movedFigures, otherMoved } from '../commands/moved.ts';
import type { Figure, MovedFigure } from '../commands/moved.ts';
import type { Outputs } from '../engine/protocol.ts';
import type { Loss, LossParts } from '../measure/row.ts';
import { breaksOf, isChaosInoculated, wearableOf } from './breaks.ts';
import type { Tried } from './breaks.ts';
import { carriedOf } from './carried.ts';

type ExtraCell = Pick<Figure, 'name' | 'unit'> & { readonly label: string };

/** What SC4 asks for and the headline leaves out. */
const EXTRA = [
  { name: 'StunAvoidChance', label: 'Chance to avoid stun', unit: '%' },
  { name: 'FreezeAvoidChance', label: 'Chance to avoid freeze', unit: '%' },
  { name: 'ChillAvoidChance', label: 'Chance to avoid chill', unit: '%' },
  { name: 'IgniteAvoidChance', label: 'Chance to avoid ignite', unit: '%' },
  { name: 'ShockAvoidChance', label: 'Chance to avoid shock', unit: '%' },
  { name: 'BleedAvoidChance', label: 'Chance to avoid bleeding', unit: '%' },
  { name: 'PoisonAvoidChance', label: 'Chance to avoid poison', unit: '%' },
  { name: 'LifeRegenRecovery', label: 'Life regenerated per second', unit: '' },
  { name: 'ManaRegenRecovery', label: 'Mana regenerated per second', unit: '' },
  { name: 'EnergyShieldRegenRecovery', label: 'Energy shield regenerated per second', unit: '' },
  { name: 'EnergyShieldRecharge', label: 'Energy shield recharged per second', unit: '' },
  { name: 'LifeLeechGainRate', label: 'Life leeched or gained on hit per second', unit: '' },
  { name: 'ManaLeechGainRate', label: 'Mana leeched or gained on hit per second', unit: '' },
  {
    name: 'EnergyShieldLeechGainRate',
    label: 'Energy shield leeched or gained on hit per second',
    unit: '',
  },
  { name: 'LifeUnreserved', label: 'Unreserved life', unit: '' },
  { name: 'ManaUnreserved', label: 'Unreserved mana', unit: '' },
  { name: 'EffectiveMovementSpeedMod', label: 'Movement speed, times the normal', unit: '' },
] as const satisfies readonly ExtraCell[];

/** SC4's order: damage, pools, max hits, resistances, avoidance, recovery, cost against the pool, movement. */
const ORDER = [
  /^(?:Minion\.|Squire\.)?(?:CombinedDPS|TotalDPS|TotalDotDPS|FullDPS)$/,
  /^(?:(?:Physical|Chaos)TotalPool|(?:Squire\.)?(?:TotalEHP|Life|EnergyShield|Ward)|Mana|Squire\.Toughness)$/,
  /^[A-Z][a-z]+MaximumHitTaken$/,
  /^[A-Z][a-z]+Resist$/,
  /^(?:Armour|PhysicalDamageReduction|Evasion|EvadeChance|DeflectChance|DeflectionRating)$|(?:Avoid|Block|Suppression|Dodge)Chance$/,
  /(?:RegenRecovery|Recharge|LeechGainRate)$/,
  /Cost$|Unreserved$|^Spirit$/,
  /^EffectiveMovementSpeedMod$/,
] as const;
const orderOf = (name: string): number => ORDER.findIndex((pattern) => pattern.test(name));

/** Whether a row prints this output among its losses and gains when it moves. */
export const isShown = (name: string): boolean => orderOf(name) !== -1;

const isCost = (name: string): boolean => name.endsWith('Cost');
const NO_COST = { kind: 'computed', value: 0 } as const satisfies AnswerValue;

/** A cost belongs to a skill, and one that is not paid counts as 0: the headline says "nothing" or leaves it out. */
const asPaid = (figure: Figure, { base, after }: Tried): Figure => {
  if (!isCost(figure.name)) {
    return figure;
  }
  const { label } = figure.before.label === 'Cost' ? figure.after : figure.before;
  const end = ({ value }: Figure['before'], skill: string | undefined): Figure['before'] => ({
    label: skill === undefined ? label : `${label}, ${skill}`,
    value: value.kind === 'computed' && value.value === 'nothing' ? NO_COST : value,
  });
  return {
    ...figure,
    before: end(figure.before, base.facts.mainSkill?.name),
    after: end(figure.after, after.facts.mainSkill?.name),
  };
};

/** A figure PoB holds on one side alone did appear or go, so it has a direction. */
const withDirection = (figure: MovedFigure): MovedFigure => {
  const { before, after, name } = figure;
  const absent = [before, after].map(({ value }) => value.kind === 'not computed here');
  if (
    figure.direction !== 'not comparable' ||
    before.label !== after.label ||
    absent[0] === absent[1]
  ) {
    return figure;
  }
  return { ...figure, direction: (absent[0] === true) === isCost(name) ? 'worse' : 'better' };
};

/** Numbers that say nothing of this build: its own hit beside its minion's, and what Chaos Inoculation settles. */
const doesNotMatter = (name: string, { base, after }: Tried): boolean => {
  const isMinions =
    (base.facts.mainSkill?.minion ?? null) !== null &&
    (after.facts.mainSkill?.minion ?? null) !== null;
  return (
    (isMinions && /^(?:Combined|Total|TotalDot)DPS$/.test(name)) ||
    (isChaosInoculated(after.outputs) &&
      /^(?:Life|LifeUnreserved|ChaosResist|ChaosTotalPool)$/.test(name))
  );
};

const extraFigures = ({ base, after }: Tried): readonly Figure[] => {
  // With nothing reserved it is the pool itself, which has its own row.
  const isWholePool = (name: string): boolean =>
    name.endsWith('Unreserved') &&
    [base, after].every(({ outputs }) => outputs.get(name) === outputs.get(name.slice(0, 4)));
  return EXTRA.filter(({ name }) => !isWholePool(name)).map(({ name, label, unit }) => {
    const end = (outputs: Outputs): Figure['before'] => ({
      label,
      value: valueOf(outputs.get(name)),
    });
    return { name, unit, before: end(base.outputs), after: end(after.outputs) };
  });
};

/** The shown figures that moved, in the order of SC4. Both the losses and the gains of a row come from here. */
export const figuresOf = (game: Game, tried: Tried): readonly MovedFigure[] => {
  const side = ({ outputs, facts }: Tried['base']): Parameters<typeof headlineFigures>[0] => ({
    headline: headlineOf(game, outputs, facts),
    outputs,
    skill: facts.mainSkill?.name ?? 'No main skill',
  });
  const inHeadline = headlineFigures(side(tried.base), side(tried.after), (outputs, name) =>
    isCost(name) ? NO_COST : valueOf(outputs.get(name)),
  );
  const all = [...inHeadline, ...extraFigures(tried)]
    .filter(({ name }) => !doesNotMatter(name, tried))
    .map((figure) => asPaid(figure, tried));
  const places = all
    .map(({ name }, at) => ({ name, at, part: orderOf(name) }))
    .toSorted((a, b) => (a.part === b.part ? a.at - b.at : a.part - b.part));
  // Another label over the same value moved nothing.
  const moved = movedFigures(all)
    .filter(
      ({ before, after }) =>
        valueText(before.value) !== valueText(after.value) || before.label === after.label,
    )
    .map(withDirection);
  return places.flatMap(({ name }) => moved.filter((figure) => figure.name === name));
};

/** What a row calls a figure. Two labels mean two things, which no difference joins. */
export const figureLabel = ({ before, after, unit }: MovedFigure): string => {
  const label =
    before.label === after.label
      ? after.label
      : `${before.label}, now ${after.label}, two figures that do not compare`;
  return unit === '%' ? `${label} (%)` : label;
};

/** What `losses`, `moved`, `wearable`, `carried` and `leftBehind` of a row hold. */
export const lossesOf = (game: Game, tried: Tried): LossParts => {
  const { base, after, notes } = tried;
  const found = breaksOf(game, tried);
  const told = new Set(found.map(({ output }) => output));
  const lower = figuresOf(game, tried)
    .filter(({ name, direction }) => direction !== 'better' && !told.has(name))
    .map((figure): Loss => ({
      breaks: false,
      kind: 'output',
      what: figureLabel(figure),
      from: figure.before.value,
      to: figure.after.value,
    }));
  const losses = found.map(({ loss }) => loss);
  return {
    losses: [
      ...losses.filter(({ breaks }) => breaks),
      ...carriedOf(tried),
      ...lower,
      ...losses.filter(({ breaks }) => !breaks),
    ],
    moved: otherMoved(base.outputs, after.outputs, []).map((name) => ({
      name,
      from: valueOf(base.outputs.get(name)),
      to: valueOf(after.outputs.get(name)),
    })),
    wearable: wearableOf(tried),
    carried: notes.carried,
    leftBehind: notes.leftBehind,
  };
};
