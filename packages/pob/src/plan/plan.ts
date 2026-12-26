// Where passive points go (S45 R1 to R5, R8, D-S45-1 to 5): `planOf` spends `points` greedily or takes the path `to` one passive, with a respec only when `swap` asks for one, and measures the plan once as one state against the build as it was. The data of S45 "outputs"; the command's held run calls it.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { PassiveWord } from '../changes/change.ts';
import { refuse } from '../commands/command.ts';
import type { Call } from '../commands/command.ts';
import type { Attribute } from '../engine/taken-passive.ts';
import type { NamedPassive } from '../engine/try-notes.ts';
import type { By } from '../measure/score.ts';
import { pathTo } from './path-to.ts';
import type { PathNode } from './path-to.ts';
import { respecOf } from './respec.ts';
import type { Respec } from './respec.ts';
import { stateNow, stepsOf, wholeOf } from './steps.ts';
import type { ListWords, State, Step, StepsEnd, Whole } from './steps.ts';

/** The caller's words: exactly one of `points` and `to`. */
export type PlanAsked = {
  /** Spend so many points, 1 to 15. */
  readonly points?: number;
  /** Reach this passive, by its name or id. */
  readonly to?: PassiveWord;
  /** How many points may be given back, 0 to 15. Absent = 0 (D4). */
  readonly swap?: number;
  readonly by?: By;
  readonly weaponSet?: 1 | 2;
  readonly attribute?: Attribute;
  /** Small passives too. */
  readonly small?: boolean;
};

export type PlanContext = {
  readonly call: Call;
  /** The held build as it was: every whole measurement stands on it. */
  readonly build: PobBuild;
  /** The points the character spends where the build records them (S45 R6). Absent = PoB's estimate alone. */
  readonly spends?: number;
  /** A step done, for the held run (S41 `startRun`'s `step`). */
  readonly step?: (text: string) => void;
};

/** The points of a plan (R5). Counts, never a measurement. */
export type PlanPoints = {
  /** The points the plan's steps or path take. */
  readonly spent: number;
  /** What the character has after the plan as PoB's row reads it, below 0 = over. Null when no row told it. */
  readonly left: number | null;
  /** What `left` rests on (D-S45-4). */
  readonly restsOn:
    { readonly kind: 'estimate' } | { readonly kind: 'spends'; readonly spends: number };
};

export type PointsPlan = {
  readonly kind: 'points';
  readonly asked: number;
  readonly respec: Respec | null;
  readonly steps: readonly Step[];
  readonly end: StepsEnd;
  /** Null when there is nothing to measure: no step and no removal. */
  readonly whole: Whole | null;
  readonly points: PlanPoints;
};

export type ToPlan = {
  readonly kind: 'to';
  readonly target: NamedPassive;
  readonly nodes: readonly PathNode[];
  readonly whole: Whole;
  readonly points: PlanPoints;
};

export type Plan =
  PointsPlan | ToPlan | { readonly kind: 'allocated already'; readonly target: NamedPassive };

const WHOLE = 'the whole plan';

const restsOn = ({ spends }: PlanContext): PlanPoints['restsOn'] =>
  spends === undefined ? { kind: 'estimate' } : { kind: 'spends', spends };

const wordsOf = ({ weaponSet, attribute, small }: PlanAsked): ListWords => ({
  ...(weaponSet === undefined ? {} : { weaponSet }),
  ...(attribute === undefined ? {} : { attribute }),
  ...(small === undefined ? {} : { small }),
});

/** What the arguments cannot be, before anything is measured. */
const misfit = ({ points, to, swap = 0 }: PlanAsked): Refusal | null => {
  if ((points === undefined) === (to === undefined)) {
    return {
      code: 'bad-arguments',
      message: '`plan` takes exactly one of `points` and `to`. Nothing was measured.',
      hint: '`points`: how many points to spend, 1 to 15; `to`: the name or id of the passive to reach',
    };
  }
  return to !== undefined && swap > 0
    ? {
        code: 'bad-arguments',
        message:
          '`swap` gives points back for `points` to spend, a path `to` a passive takes none back. Nothing was measured.',
        hint: '`points` with `swap`, or `to` without it',
      }
    : null;
};

const pointsPlan = async (
  context: PlanContext,
  { held, points }: { readonly held: State; readonly points: number },
  asked: PlanAsked,
): Promise<Result<PointsPlan, Refusal>> => {
  const { call, step } = context;
  const { swap = 0, by } = asked;
  let respec: Respec | null = null;
  let from = held;
  if (swap > 0) {
    const out = await respecOf(held, { swap, by }, call);
    if (!out.ok) {
      return out;
    }
    ({ respec, after: from } = out.value);
  }
  const stepped = await stepsOf(
    {
      ...{ from, budget: points + (respec?.freed ?? 0), words: wordsOf(asked), by },
      kept: respec?.out.flatMap(({ went }) => went.map(({ id }) => id)) ?? [],
      told: ({ row, points: taken }, at) =>
        step?.(`step ${String(at)}: ${row.name}, ${String(taken)} points`),
    },
    call,
  );
  if (!stepped.ok) {
    return stepped;
  }
  const { steps, end } = stepped.value;
  const changes = [...(respec?.out ?? []), ...steps].flatMap(({ row }) => row.changes);
  const whole =
    changes.length === 0 ? null : await wholeOf(held, { name: WHOLE, changes, by }, call);
  if (whole !== null && !whole.ok) {
    return whole;
  }
  const left = whole?.value.row.pointsSpare ?? steps.at(-1)?.row.pointsSpare ?? null;
  return {
    ok: true,
    value: {
      ...{ kind: 'points', asked: points, respec, steps, end, whole: whole?.value ?? null },
      points: {
        spent: steps.reduce((sum, each) => sum + each.points, 0),
        ...{ left, restsOn: restsOn(context) },
      },
    },
  };
};

/** The plan of `asked` on the held build of `context`, or why there is none. */
export const planOf = async (
  context: PlanContext,
  asked: PlanAsked,
): Promise<Result<Plan, Refusal>> => {
  const wrong = misfit(asked);
  if (wrong !== null) {
    return refuse(wrong.code, wrong.message, wrong.hint);
  }
  const { call, build } = context;
  const held = await stateNow(build, call);
  if (!held.ok) {
    return held;
  }
  const { points, to, by, weaponSet, attribute } = asked;
  if (points !== undefined) {
    return pointsPlan(context, { held: held.value, points }, asked);
  }
  if (to === undefined) {
    throw new Error('a plan with neither points nor to passed its arguments');
  }
  const path = await pathTo(
    held.value,
    {
      to,
      by,
      ...(weaponSet === undefined ? {} : { weaponSet }),
      ...(attribute === undefined ? {} : { attribute }),
    },
    call,
  );
  if (!path.ok) {
    return path;
  }
  if (path.value.kind === 'allocated already') {
    return { ok: true, value: path.value };
  }
  const { row } = path.value.whole;
  const spent = row.points ?? path.value.nodes.length;
  return {
    ok: true,
    value: {
      ...path.value,
      points: { spent, left: row.pointsSpare, restsOn: restsOn(context) },
    },
  };
};
