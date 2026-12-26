// The respec of a plan (S45 R8, D-S45-5): each allocated passive that is not an ascendancy passive taken out with what hangs on it (S41's `remove`), the least loss per point first, while their points fit in `swap`; a removal that breaks something is skipped and said.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { measure } from '../commands/ask-engine.ts';
import type { Call } from '../commands/command.ts';
import type { Change, Passive } from '../engine/protocol.ts';
import type { NamedPassive } from '../engine/try-notes.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import type { By } from '../measure/score.ts';
import { rowsOn, stateAfter } from './steps.ts';
import type { State } from './steps.ts';

/** PoB's starts are no points (R6), nor is what a quest gave. */
const NO_POINT = ['ClassStart', 'AscendClassStart'] as const;

type Removal = {
  readonly passive: NamedPassive;
  /** It and every passive that hangs on it, as PoB took them out. */
  readonly went: readonly NamedPassive[];
  /** Its removal measured alone against the build as it was. */
  readonly row: MeasuredRow;
};

type Skipped = { readonly passive: NamedPassive; readonly why: string };

export type Respec = {
  readonly swap: number;
  /** What goes out, in the order it was taken. */
  readonly out: readonly Removal[];
  /** What was passed over before `swap` was used up, with why. */
  readonly skipped: readonly Skipped[];
  /** The points the removals give back: the passives that went, a count. */
  readonly freed: number;
};

type Weighed = {
  readonly passive: Passive;
  readonly row: Row;
  /** Null when the row has no number to go by. */
  readonly went: readonly NamedPassive[] | null;
};

const isPoint = ({ ascendancy, type, isQuestReward }: Passive): boolean =>
  ascendancy === null && !isQuestReward && !NO_POINT.some((start) => start === type);

const removalOf = ({ id }: Passive): Change => ({ kind: 'passive', act: 'remove', passive: id });

const named = ({ id, name }: Pick<Passive, 'id' | 'name'>): NamedPassive => ({ id, name });

/** What PoB took out with the removal: the allocated passives it no longer holds. */
const wentWith = async (
  held: State,
  { passive, row }: Pick<Weighed, 'passive' | 'row'>,
  call: Call,
): Promise<Result<readonly NamedPassive[] | null, Refusal>> => {
  if (row.status !== 'measured' || row.score === null) {
    return { ok: true, value: null };
  }
  const after = await measure(held.build, [removalOf(passive)], call);
  if (!after.ok) {
    return after;
  }
  const left = new Set(after.value.facts.passives.allocated.map(({ id }) => id));
  const went = held.measured.facts.passives.allocated
    .filter((each) => isPoint(each) && !left.has(each.id))
    .map(named);
  return { ok: true, value: went };
};

/** The loss per point, the least first, ties to the lower id. A removal with no number goes last. */
const perPoint = ({ row, went }: Weighed): number =>
  went === null || went.length === 0 || typeof row.score !== 'number'
    ? -Infinity
    : row.score / went.length;

const whyNot = ({ row, went }: Weighed, left: number): string | null => {
  if (row.reason !== null) {
    return `${row.status === 'refused' ? 'refused' : 'not measured'}: ${row.reason.message}`;
  }
  const breaks = row.losses.filter(({ breaks: isBreak }) => isBreak).map(({ what }) => what);
  if (breaks.length > 0) {
    return `it breaks ${breaks.join(', ')}`;
  }
  if (went === null) {
    return 'its loss has no number to go by';
  }
  return went.length > left
    ? `it gives back ${String(went.length)} points with what hangs on it, more than the ${String(left)} of swap left`
    : null;
};

/** Walks the removals in order while `swap` has points left. */
const chosen = (weighed: readonly Weighed[], swap: number): Omit<Respec, 'swap'> => {
  const out: Removal[] = [];
  const skipped: Skipped[] = [];
  const gone = new Set<number>();
  let left = swap;
  for (const each of weighed) {
    if (left === 0) {
      break;
    }
    if (gone.has(each.passive.id)) {
      continue;
    }
    const why = whyNot(each, left);
    if (why !== null || each.went === null || each.row.status !== 'measured') {
      skipped.push({ passive: named(each.passive), why: why ?? 'not measured' });
      continue;
    }
    out.push({ passive: named(each.passive), went: each.went, row: each.row });
    each.went.forEach(({ id }) => gone.add(id));
    left -= each.went.length;
  }
  return { out, skipped, freed: swap - left };
};

/** The removals, and the build without them that the steps start from. */
export const respecOf = async (
  held: State,
  { swap, by }: { readonly swap: number; readonly by: By | undefined },
  call: Call,
): Promise<Result<{ readonly respec: Respec; readonly after: State }, Refusal>> => {
  const passives = held.measured.facts.passives.allocated.filter(isPoint);
  const candidates = passives.map((passive) => ({
    ...{ name: `without ${passive.name}`, marks: [] },
    changes: [removalOf(passive)],
  }));
  const done = await rowsOn(held, { candidates, by }, call);
  if (!done.ok) {
    return done;
  }
  const asked = await Promise.all(
    passives.map(async (passive, at) => {
      const row = done.value.rows[at];
      if (row === undefined) {
        throw new Error('the removals gave fewer rows than passives');
      }
      const went = await wentWith(held, { passive, row }, call);
      return went.ok ? { ok: true as const, value: { passive, row, went: went.value } } : went;
    }),
  );
  const weighed: Weighed[] = [];
  for (const each of asked) {
    if (!each.ok) {
      return each;
    }
    weighed.push(each.value);
  }
  const ordered = weighed.toSorted((a, b) =>
    perPoint(a) === perPoint(b) ? a.passive.id - b.passive.id : perPoint(b) - perPoint(a),
  );
  const respec = { swap, ...chosen(ordered, swap) };
  if (respec.out.length === 0) {
    return { ok: true, value: { respec, after: held } };
  }
  const changes = respec.out.flatMap(({ row }) => row.changes);
  const label = `${held.build.id} without ${String(respec.out.length)} passives of the plan`;
  const after = await stateAfter(held, { changes, label }, call);
  return after.ok ? { ok: true, value: { respec, after: after.value } } : after;
};
