// The part of a source (S44 R10, D-S44-4): the formula calculated once more without all its lines. Calculated, never called a worth: that one is measured.
import type { ReadLine } from '../engine/explain-request.ts';
import type { SourcePart, SourceWithLines } from './explanation.ts';
import { evaluate, groupsOf } from './formula.ts';
import type { Calculation, Question } from './formula.ts';
import { proofOf, toRowNumber } from './proof.ts';

const none = (noPart: string): SourcePart => ({ part: null, noPart });

/** The groups under each step, through the steps it stands on, without those that fix it. A step many stand on is read once. */
const groupsUnder = ({ steps }: Calculation): ReadonlyMap<string, ReadonlySet<string>> => {
  const found = new Map<string, ReadonlySet<string>>();
  const under = (id: string): ReadonlySet<string> => {
    const known = found.get(id);
    if (known !== undefined) {
      return known;
    }
    const step = steps.get(id)?.step;
    if (step === undefined) {
      return new Set();
    }
    const fixing = new Set((step.fixed ?? []).map(({ group }) => group));
    const groups = new Set([
      ...groupsOf(step).filter((group) => !fixing.has(group)),
      ...step.terms.flatMap((term) => (term.from === 'step' ? [...under(term.step)] : [])),
    ]);
    found.set(id, groups);
    return groups;
  };
  for (const id of steps.keys()) {
    under(id);
  }
  return found;
};

type Both = {
  readonly whole: Calculation;
  readonly less: Calculation;
  /** The groups under each step of `whole`. */
  readonly under: ReadonlyMap<string, ReadonlySet<string>>;
};

/** Why a source that stands in the formula moves nothing there. */
const zeroReason = (own: ReadonlySet<string>, { whole, less, under }: Both): string => {
  const held = [...whole.steps.values()].filter(({ step }) =>
    [...own].some((group) => under.get(step.id)?.has(group) === true),
  );
  const fixed = held.find((each) => each.fixed !== null);
  if (fixed !== undefined) {
    return `"${fixed.step.label}" is fixed by "${fixed.fixed?.label ?? ''}", its lines give nothing while that stands`;
  }
  const capped = held.find(({ rounded, cap }) => cap !== null && rounded >= cap);
  if (capped !== undefined) {
    return `"${capped.step.label}" stays at its cap without it`;
  }
  // A step that moved and is then taken times 0 is lost there, not in a rounding.
  const isRoundedAway = held.some(({ step, joined, value }) => {
    const without = less.steps.get(step.id);
    return joined !== without?.joined && value === without?.value;
  });
  return isRoundedAway
    ? "what it adds is lost in Path of Building's rounding"
    : 'the formula makes the same number without it';
};

/** One a source, in their order. No source has a part unless the formula is proven to make PoB's number. */
export const partsOf = (
  question: Question,
  sources: readonly SourceWithLines[],
): readonly SourcePart[] => {
  const { proof } = proofOf(question);
  if (proof.kind !== 'rebuilt') {
    const text = proof.kind === 'listed' ? proof.why.text : proof.why;
    return sources.map(() => none(`the number is not rebuilt: ${text}`));
  }
  const whole = evaluate(question);
  const used = new Set([...whole.steps.values()].flatMap(({ step }) => groupsOf(step)));
  const groupOf = new Map<ReadLine, string>(
    question.end.read.groups.flatMap((group) =>
      group.failed === null ? group.lines.map((line) => [line, group.id] as const) : [],
    ),
  );
  const under = groupsUnder(whole);
  const shown = Math.abs(whole.asked.value);
  return sources.map(({ source: { feeds }, read }) => {
    const own = new Set(read.map((line) => groupOf.get(line) ?? '').filter((id) => used.has(id)));
    if (own.size === 0) {
      return none(
        feeds.length === 0
          ? 'none of its lines stands in this formula'
          : `it works through ${feeds.map(({ output }) => output).join(', ')}, so this formula does not show its part`,
      );
    }
    const less = evaluate(question, { lines: new Set(read), quotients: whole.quotients });
    const amount = whole.asked.value - less.asked.value;
    if (Number.isNaN(amount)) {
      return none('without its lines the formula makes no number');
    }
    return {
      part: {
        amount: toRowNumber(amount),
        relative: shown === 0 ? null : toRowNumber(amount / shown),
      },
      noPart: amount === 0 ? zeroReason(own, { whole, less, under }) : null,
    };
  });
};
