// ContractViolation (S1 data, R1): the refusal of every parse, naming the schema and at most 20 issues with their JSON paths.
import type { z } from 'zod';

export const MAX_VIOLATION_ISSUES = 20;

export type ContractIssue = {
  readonly path: readonly (string | number)[];
  readonly message: string;
};

export type ContractViolation = {
  readonly kind: 'contract';
  readonly schema: string;
  readonly issues: readonly ContractIssue[];
};

// A symbol key has no JSON spelling: it is reported by its description.
const pathKey = (key: PropertyKey): string | number =>
  typeof key === 'symbol' ? (key.description ?? key.toString()) : key;

// zod reports unknown members as one issue on their parent: R1 names each member by its own path.
const toContractIssues = (issue: z.core.$ZodIssue): ContractIssue[] => {
  const path = issue.path.map(pathKey);
  return issue.code === 'unrecognized_keys'
    ? issue.keys.map((key) => ({ path: [...path, key], message: `Unrecognized key: "${key}"` }))
    : [{ path, message: issue.message }];
};

/** Builds a violation from zod issues, one per unknown member, keeping the first 20. */
export const violationFromIssues = (
  schema: string,
  issues: readonly z.core.$ZodIssue[],
): ContractViolation => ({
  kind: 'contract',
  schema,
  issues: issues.flatMap(toContractIssues).slice(0, MAX_VIOLATION_ISSUES),
});
