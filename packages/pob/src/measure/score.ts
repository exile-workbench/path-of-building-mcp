// What "better" means in one run: the stats of `by` read once off the base, then every row weighed by that one ruler, as relative changes.
import type { Game, Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { damageRows, isMainSquire } from '../answers/damage.ts';
import { headlineOf } from '../answers/headline.ts';
import { HIS_OUTPUT, isOnHim } from '../answers/squire.ts';
import { figureValue } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import { headlineFigures } from '../commands/moved.ts';
import { closest } from '../config/closest.ts';
import type { Change, Measurement } from '../engine/protocol.ts';
import { isBetterWhenLower } from './better-when-lower.ts';
import type { Column, RowNumber } from './row.ts';

type WeightedStat = {
  readonly stat: string;
  readonly weight: number;
  /** The most of its gain that counts, 1 = its double. Only a score of our own has one, never the caller's. */
  readonly gainAtMost?: number;
};

/** One stat, or several with their weights. A stat is PoB's name of an output or the word `damage`. */
export type By = string | readonly WeightedStat[];

const DAMAGE = 'damage';
const POOL = 'TotalEHP';
/** A hit pool grows many times over where it was thin: more than its double outweighs no loss of damage. */
export const MOST_POOL_GAIN = 1;

const StatSchema = z
  .string()
  .min(1)
  .max(200)
  .describe(
    "An output by PoB's name, as `stats` prints it, or `damage`: the main skill's own figure, the minion's for a minion skill",
  );

export const BySchema: z.ZodType<By> = z
  .union([
    StatSchema,
    z
      .array(
        z.strictObject({
          stat: StatSchema,
          weight: z
            .number()
            .describe(
              'Times the relative change. A cost and a hit taken count as better when lower by themselves, a weight below 0 turns any stat round',
            ),
        }),
      )
      .min(1)
      .max(20),
  ])
  .describe(
    'What "better" means: one stat, or several with weights, added up as relative changes. Without it: damage with weight 1 and TotalEHP with weight 0.5, of whose gain at most +100% counts',
  );

const DEFAULT_BY = [
  { stat: DAMAGE, weight: 1 },
  { stat: POOL, weight: 0.5, gainAtMost: MOST_POOL_GAIN },
] as const satisfies By;

/** What a change of the Squire's gear alone is scored by. */
export const HIS_BY: By = [
  { stat: `${HIS_OUTPUT}CombinedDPS`, weight: 1 },
  { stat: `${HIS_OUTPUT}${POOL}`, weight: 0.5, gainAtMost: MOST_POOL_GAIN },
] as const;

/** What a change of his gear and of the character's together is scored by. */
export const HIS_AND_OWN_BY: By = [...HIS_BY, ...DEFAULT_BY] as const;

/** A stat of the run: what the head of an answer names. */
type RulerStat = WeightedStat & { readonly label: string; readonly lessIsBetter: boolean };

/** What "better" means in a run, as plain data. */
export type RulerWords = {
  /** What the score adds up. */
  readonly stats: readonly RulerStat[];
  /** What was asked for and cannot be weighed on this base, with the reason. */
  readonly leftOut: readonly (RulerStat & { readonly reason: string })[];
  /** What a change of the Squire's gear is scored by, in a run that has others too. */
  readonly squire?: Omit<RulerWords, 'squire'>;
};

export type Ruler = RulerWords & {
  /** The columns and the score of one state against the base. */
  readonly weigh: (after: Measurement) => {
    readonly columns: readonly Column[];
    readonly score: RowNumber | null;
  };
};

/** A number to compare. Two of another `kind` are two things no difference joins. */
type Figure = {
  readonly name: string;
  readonly label: string;
  readonly kind: string;
  readonly value: AnswerValue;
};

// The minion first, as `damageRows` gives them. Its label ends in the kind of damage, and no kind holds a comma.
const damageFigure = ({ outputs, facts }: Measurement): Figure => {
  const [row] = damageRows(outputs, facts);
  if (row === undefined) {
    throw new Error('a build has no damage row at all');
  }
  const { name, label, value } = row;
  return { name, label, value, kind: label.split(', ').at(-1) ?? label };
};

const numberIn = (value: AnswerValue): number | null => {
  switch (value.kind) {
    case 'infinite':
      return Infinity;
    case 'minus infinite':
      return -Infinity;
    case 'computed':
      return typeof value.value === 'number' ? value.value : null;
    case 'not computed here':
    case 'not measured':
      return null;
  }
};

const rowNumber = (value: number | null): RowNumber | null => {
  const word = value === Infinity ? 'infinite' : 'minus infinite';
  const told: RowNumber | null = value === null || Number.isFinite(value) ? value : word;
  return Number.isNaN(value) ? null : told;
};
/** Why a base takes no relative change, null when it does. */
const unfitBase = ({ value }: Figure): string | null => {
  const base = numberIn(value);
  if (base === null) {
    return value.kind === 'not measured' ? value.reason : 'it is no number here';
  }
  if (base === 0) {
    return 'its base is 0';
  }
  return Number.isFinite(base) ? null : 'its base is infinite';
};

type Weighed = WeightedStat & { readonly base: Figure };

const relativeOf = (base: Figure, after: Figure): number | null => {
  const [from, to] = [numberIn(base.value), numberIn(after.value)];
  return from === null || to === null || unfitBase(base) !== null || base.kind !== after.kind
    ? null
    : (to - from) / Math.abs(from);
};

const columnOf = ({ weight, base }: Weighed, after: Figure, relative: number | null): Column => {
  const head = {
    stat: base.name,
    label: base.label === after.label ? base.label : `${base.label}, now ${after.label}`,
    from: base.value,
    to: after.value,
    weight,
  };
  return numberIn(base.value) === 0
    ? { ...head, relative: null, baseIsZero: true }
    : { ...head, relative: rowNumber(relative), baseIsZero: false };
};

type Labels = ReadonlyMap<string, string>;

const skillOf = ({ facts }: Measurement): string => facts.mainSkill?.name ?? 'No main skill';

/** What an answer calls the outputs it shows in `state`, a figure of the skill by the skill of that state. */
const labelsOf = (game: Game, base: Measurement, state: Measurement): Labels => {
  const side = (of: Measurement): Parameters<typeof headlineFigures>[0] => ({
    headline: headlineOf(game, of.outputs, of.facts),
    outputs: of.outputs,
    skill: skillOf(of),
  });
  const figures = headlineFigures(side(base), side(state), (outputs, name) =>
    figureValue(outputs, name),
  );
  return new Map(figures.map(({ name, after }) => [name, after.label]));
};
const STATS_NAMED = 8;

const refused = (message: string, hint: string): Result<never, Refusal> => ({
  ok: false,
  error: { code: 'bad-arguments', message, hint },
});

/** Every stat once with the sum of its weights, the two default columns first. */
const weightsOf = (by: By, damageName: string): readonly WeightedStat[] => {
  const weights = new Map<string, WeightedStat>([
    [DAMAGE, { stat: DAMAGE, weight: 0 }],
    [POOL, { stat: POOL, weight: 0 }],
  ]);
  for (const { stat, weight, ...most } of typeof by === 'string' ? [{ stat: by, weight: 1 }] : by) {
    // The damage by its output name is the same figure: asked twice it is one column.
    const word = stat === damageName ? DAMAGE : stat;
    const sum = (weights.get(word)?.weight ?? 0) + weight;
    weights.set(word, { ...most, stat: word, weight: sum });
  }
  return [...weights.values()];
};

type Ruled = {
  readonly base: Measurement;
  readonly weighed: readonly Weighed[];
  readonly counted: readonly Weighed[];
  readonly labels: Labels;
  readonly labelsIn: (state: Measurement) => Labels;
};

const figureIn = (state: Measurement, stat: string, labels: Labels): Figure => {
  if (stat === DAMAGE) {
    return damageFigure(state);
  }
  const value = figureValue(state.outputs, stat);
  return { name: stat, label: labels.get(stat) ?? stat, kind: stat, value };
};

const weighWith =
  ({ base, weighed, counted, labels, labelsIn }: Ruled): Ruler['weigh'] =>
  (after) => {
    // Only another main skill moves a label, and a list of passives has none in a thousand rows.
    const names = skillOf(base) === skillOf(after) ? labels : labelsIn(after);
    const rows = weighed.map((each) => {
      const to = figureIn(after, each.stat, names);
      return { each, to, relative: relativeOf(each.base, to) };
    });
    // A row that lacks one of the stats is not measured by the ruler of the others, so it has no score.
    const score = rows
      .filter(({ each }) => counted.includes(each))
      .reduce<number | null>((sum, { each, relative }) => {
        const sign = isBetterWhenLower(each.base.name) ? -1 : 1;
        const gain = Math.min(relative ?? 0, each.gainAtMost ?? Infinity);
        return sum === null || relative === null ? null : sum + sign * each.weight * gain;
      }, 0);
    return {
      columns: rows.map(({ each, to, relative }) => columnOf(each, to, relative)),
      score: rowNumber(score),
    };
  };

const noNumber = (stat: string, { outputs }: Measurement): Result<never, Refusal> => {
  const numbers = [...outputs].flatMap(([name, raw]) => (typeof raw === 'number' ? [name] : []));
  return refused(
    `"${stat}" in \`by\` is no number of this build, nothing was ranked.`,
    `the closest ones: ${closest(stat, numbers, 3).join(', ')}`,
  );
};

const named = ({ base: { name, label }, ...asked }: Weighed): RulerStat => ({
  ...{ ...asked, label, lessIsBetter: isBetterWhenLower(name) },
});

/** Every stat of `by` read off the base, and which of them it can be compared by. */
const ruledBy = (
  game: Game,
  base: Measurement,
  by: By,
): Ruled & Pick<RulerWords, 'leftOut'> & { readonly asked: readonly Weighed[] } => {
  const labelsIn = (state: Measurement): Labels => labelsOf(game, base, state);
  const labels = labelsIn(base);
  const weighed = weightsOf(by, damageFigure(base).name).map((each): Weighed => ({
    ...each,
    base: figureIn(base, each.stat, labels),
  }));
  const asked = weighed.filter(({ weight }) => weight !== 0);
  const counted = asked.filter((each) => unfitBase(each.base) === null);
  const leftOut = asked.flatMap((each) => {
    const reason = unfitBase(each.base);
    return reason === null ? [] : [{ ...named(each), reason }];
  });
  return { base, weighed, asked, counted, leftOut, labels, labelsIn };
};

/** The ruler of a run, or why this base cannot be ranked by what was asked. */
export const rulerOf = (
  game: Game,
  base: Measurement,
  by: By = DEFAULT_BY,
): Result<Ruler, Refusal> => {
  const ruled = ruledBy(game, base, by);
  const { weighed, counted, leftOut, labels } = ruled;
  const unknown = weighed.find(
    ({ stat, base: { value } }) => stat !== DAMAGE && stat !== POOL && numberIn(value) === null,
  );
  if (unknown !== undefined) {
    return noNumber(unknown.stat, base);
  }
  if (counted.length === 0) {
    const fits = (stat: string): boolean => unfitBase(figureIn(base, stat, labels)) === null;
    const why = leftOut.map(({ stat, reason }) => `${stat}: ${reason}`).join('; ');
    return refused(
      `No stat of \`by\` can be compared on this build, nothing was ranked. ${why === '' ? 'Every weight is 0' : why}.`,
      `this build has for example ${[DAMAGE, ...labels.keys()].filter(fits).slice(0, STATS_NAMED).join(', ')}`,
    );
  }
  return { ok: true, value: { stats: counted.map(named), leftOut, weigh: weighWith(ruled) } };
};

/**
 * The ruler of a change of the Squire's gear where the caller named none: his damage and his pool, with the
 * character's own beside them, which count only when the change is of the character too. Null = the change is not of him.
 */
export const squireRulers = (
  game: Game,
  base: Measurement,
): ((changes: readonly Change[]) => Ruler | null) => {
  if (base.facts.squire === undefined) {
    return () => null;
  }
  const rulerBy = (by: By): Ruler => {
    const ruled = ruledBy(game, base, by);
    // A Squire with no gear has no number yet: the first piece on him has both ends and no score.
    const counted = ruled.counted.length === 0 ? ruled.asked : ruled.counted;
    const weighed = [...ruled.asked, ...ruled.weighed.filter(({ weight }) => weight === 0)];
    return {
      ...{ stats: ruled.counted.map(named), leftOut: ruled.leftOut },
      weigh: weighWith({ ...ruled, weighed, counted }),
    };
  };
  const own = DEFAULT_BY.filter(({ stat }) => stat !== DAMAGE || !isMainSquire(base.facts));
  const [his, both] = [rulerBy(HIS_BY), rulerBy([...HIS_BY, ...own])];
  return (changes) => {
    if (!changes.some(isOnHim)) {
      return null;
    }
    return changes.every(isOnHim) ? his : both;
  };
};
