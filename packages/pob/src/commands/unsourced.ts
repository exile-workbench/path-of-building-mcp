// The assumptions of a build that the basis of an answer names (S40 T2.1): those with no source on the character, and those whose source nobody checked.
import type { UnsourcedAssumptions } from '../answers/basis.ts';
import type { Assumption, AssumptionState } from '../config/sources.ts';
import { nameOf } from './assumption-rows.ts';

export const unsourcedOf = (assumptions: readonly Assumption[]): UnsourcedAssumptions => {
  const inState = (state: AssumptionState): UnsourcedAssumptions['noSource'] =>
    assumptions.flatMap((each) =>
      each.state === state && each.value !== null
        ? [{ option: nameOf(each), value: each.value }]
        : [],
    );
  return {
    noSource: inState('no-source'),
    notChecked: inState('not-checked'),
  };
};
