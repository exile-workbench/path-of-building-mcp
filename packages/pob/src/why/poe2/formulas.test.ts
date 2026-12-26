// @layer unit. S44 R6: every PoE2 formula is whole: each step has one id, every term leads to a step that is there, and none leads back to itself.
import { describe, expect, it } from 'vitest';
import { groupsOf, termsOf, type Step } from '../formula.ts';
import { asksFor, type TableFormula } from '../table.ts';
import { poe2Formulas } from './formulas.ts';

/** The steps that stand on one that is not there or, through others, on themselves. */
const openSteps = (steps: readonly Step[]): readonly string[] => {
  const needs = (step: Step): readonly string[] =>
    termsOf(step).flatMap((term) => (term.from === 'step' ? [term.step] : []));
  const closed = new Set<string>();
  let left = steps;
  for (;;) {
    const ready = left.filter((step) => needs(step).every((id) => closed.has(id)));
    if (ready.length === 0) {
      return left.map((step) => `${step.id} stands on ${needs(step).join(', ')}`);
    }
    for (const { id } of ready) {
      closed.add(id);
    }
    left = left.filter(({ id }) => !closed.has(id));
  }
};

const faultsOf = ({ outputs, steps, asks }: TableFormula): readonly string[] => {
  const ids = new Set(steps.map(({ id }) => id));
  const twice = steps.length === ids.size ? [] : ['two steps have one id'];
  const asked = new Set(asks.groups.map(({ id }) => id));
  const unread = steps.flatMap(groupsOf).filter((id) => !asked.has(id));
  const shown = new Set(steps.map(({ output }) => output));
  const none = outputs
    .filter((output) => !shown.has(output))
    .map((output) => `no step for ${output}`);
  const wide = asks.groups.filter(({ names }) => names.length > 8).map(({ id }) => id);
  return [...twice, ...unread, ...none, ...openSteps(steps), ...wide].map(
    (fault) => `${outputs.join(', ')}: ${fault}`,
  );
};

describe('the PoE2 formulas', () => {
  it('have every step, each once and in no circle, and ask for every group they take', () => {
    expect([...new Set(poe2Formulas().flatMap(faultsOf))]).toEqual([]);
  });

  it('read one thing under one id, whichever output is asked', () => {
    const table = poe2Formulas();
    const outputs = [...new Set(table.flatMap((formula) => formula.outputs))];
    // asksFor throws where one id names two asks.
    const read = outputs.map((output) => asksFor(table, output).groups.length);

    expect(read.filter((groups) => groups === 0)).toHaveLength(2);
    expect(outputs).toHaveLength(41);
  });
});
