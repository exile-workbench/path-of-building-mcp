// The words of a plan (S45 R4, R5, R10, T12.1): the whole plan measured as one state first, what breaks before what rises, its points and what they rest on, then each step or node with its path; no sentence adds the steps' scores. The command puts the basis block last.
import { changeText, rowText, rulerText } from '../measure/order.ts';
import type { RankedRow } from '../measure/order.ts';
import type { Row } from '../measure/row.ts';
import type { Attribute, TakenPassive } from '../engine/taken-passive.ts';
import { listOf } from '../commands/words.ts';
import type { PathNode } from './path-to.ts';
import type { Plan, PlanPoints, PointsPlan, ToPlan } from './plan.ts';
import type { Respec } from './respec.ts';
import type { Step, StepsEnd, Whole } from './steps.ts';
import { addedOf, targetOf } from './steps.ts';

const ATTRIBUTE_WORDS = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' } as const;

const GREEDY =
  'The order is greedy: each step took the best score per point that breaks nothing among the passives within the points left, measured on the build with the steps before it. A pair that is strong only together is measured by `try` with both';
const OWN_SCORES =
  "Each step's score is its own, as measured at its step: the whole plan's score above is one measurement, and the steps' scores are never added up";
const SHARES =
  'What each node added: the score of the path up to it minus the score of the path up to the node before';

const pointsWord = (count: number): string =>
  `${String(count)} ${count === 1 ? 'point' : 'points'}`;

/** A node by its name, id, attribute and weapon set (R4, AC10). */
const nodeText = (
  { id, name }: { readonly id: number; readonly name: string },
  { attribute, weaponSet }: { readonly attribute: Attribute | null; readonly weaponSet: number },
): string => {
  const marks = [
    `id ${String(id)}`,
    ...(attribute === null ? [] : [ATTRIBUTE_WORDS[attribute]]),
    ...(weaponSet > 0 ? [`weapon set ${String(weaponSet)}`] : []),
  ];
  return `${name} (${marks.join(', ')})`;
};

/** A row as the table prints it, without the place and the name in front. */
const rowBody = (row: Row): string => {
  const ranked: RankedRow = { row, part: 'clean', figure: row.score, rank: null, equal: false };
  return rowText(ranked).slice(`- ${row.name}: `.length);
};

const wholeText = (title: string, { row }: Whole): string => {
  if (row.reason !== null) {
    return `${title}: not-measured: ${row.reason.message}. No gain is given: what stands below was measured part by part`;
  }
  return `${title}, measured as one state against the build as it was: ${rowBody(row)}`;
};

const pointsText = (head: string, { left, restsOn }: PlanPoints): string => {
  let rest = 'the points left are not known';
  if (left !== null) {
    rest =
      left < 0 ? `${String(-left)} more than the character has` : `${String(left)} left after it`;
  }
  const on =
    restsOn.kind === 'estimate'
      ? "on PoB's estimate of what the level and the quests give"
      : `on the ${String(restsOn.spends)} points the character spends where PoB's estimate is lower`;
  return `Points: ${head}, ${rest}, ${on}`;
};

const attributeOf = ({ as }: TakenPassive): Attribute | null =>
  as !== undefined && 'attribute' in as ? as.attribute : null;

/** One step: its passive, its points, its own score, its path node by node, and a better row that breaks under it. */
const stepLines = ({ row, points, perPoint, broken }: Step, at: number): readonly string[] => {
  const added = addedOf(row.changes);
  const weaponSet = added?.weaponSet ?? 0;
  const named = new Map((row.path ?? []).map(({ id, name }) => [id, name]));
  const nameOf = (id: number): string => named.get(id) ?? `passive ${String(id)}`;
  const target = targetOf(row);
  const path = (added?.path ?? []).map((node) =>
    nodeText({ id: node.id, name: nameOf(node.id) }, { attribute: attributeOf(node), weaponSet }),
  );
  const own = row.score === null ? 'no score' : changeText(row.score);
  return [
    `Step ${String(at)}: ${nodeText({ id: target, name: nameOf(target) }, { attribute: null, weaponSet })}, ${pointsWord(points)}, score ${changeText(perPoint)} per point as measured at its step (${own} for the step)`,
    `   Path: ${listOf(path)}`,
    ...(broken === null
      ? []
      : [`   Better by its numbers and passed over: ${broken.name}: ${rowBody(broken)}`]),
  ];
};

const removalText = ({ passive, went }: Respec['out'][number]): string =>
  `${passive.name} (${listOf(went.map(({ name }) => name))})`;

const respecLines = ({ swap, out, skipped, freed }: Respec): readonly string[] => [
  out.length === 0
    ? `Given back: nothing, of a swap of ${pointsWord(swap)}`
    : `Given back, ${pointsWord(freed)} of a swap of ${pointsWord(swap)}: ${out.map(removalText).join('; ')}`,
  ...skipped.map(({ passive, why }) => `   Not given back: ${passive.name}: ${why}`),
];

const endText = (end: StepsEnd): string | null => {
  switch (end.kind) {
    case 'spent':
      return null;
    case 'no-gain':
      return `No passive within ${pointsWord(end.left)} raises the score: ${pointsWord(end.left)} left unspent`;
    case 'rows-failed':
      return `Every row of the next step failed, so the plan ends there with ${pointsWord(end.left)} unspent: ${end.reasons}`;
    case 'refused':
      return `The next step was not measured, so the plan ends there with ${pointsWord(end.left)} unspent: ${end.refusal.message}`;
  }
};

const givenBackText = (respec: PointsPlan['respec']): string =>
  respec === null || respec.freed === 0 ? '' : ` and the ${String(respec.freed)} given back`;

const pointsPlanLines = (plan: PointsPlan): readonly string[] => {
  const { whole, steps, respec, asked, points, end } = plan;
  const ended = endText(end);
  return [
    ...(whole?.notes ?? []),
    whole === null ? `Nothing to plan. ${ended ?? ''}`.trim() : wholeText('The whole plan', whole),
    pointsText(
      `the plan spends ${String(points.spent)} of the ${String(asked)} asked${givenBackText(respec)}`,
      points,
    ),
    ...(respec === null ? [] : respecLines(respec)),
    ...(steps.length === 0 ? [] : [GREEDY, OWN_SCORES]),
    ...steps.flatMap((step, at) => stepLines(step, at + 1)),
    ...(whole === null || ended === null ? [] : [ended]),
    ...(whole === null ? [] : [rulerText(whole.ruler)]),
  ];
};

const nodeLine = (node: PathNode, at: number): string => {
  const added =
    node.share === null
      ? `no number: ${node.why ?? 'a node before it has none'}`
      : `adds ${changeText(node.share)}`;
  return `${String(at + 1)}. ${nodeText(node, node)}: ${added}`;
};

const toPlanLines = ({ target, nodes, whole, points }: ToPlan): readonly string[] => [
  ...whole.notes,
  wholeText(`The path to ${nodeText(target, { attribute: null, weaponSet: 0 })}`, whole),
  pointsText(`the path takes ${pointsWord(points.spent)}`, points),
  SHARES,
  ...nodes.map(nodeLine),
  rulerText(whole.ruler),
];

/** The plan line by line; the command adds the basis block after them (S40 R14). */
export const planText = (plan: Plan): readonly string[] => {
  switch (plan.kind) {
    case 'points':
      return pointsPlanLines(plan);
    case 'to':
      return toPlanLines(plan);
    case 'allocated already':
      return [
        `${plan.target.name} (id ${String(plan.target.id)}) is allocated already: there is no path to take, nothing was measured`,
      ];
  }
};
