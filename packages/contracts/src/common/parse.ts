// parseWith and parseJson (S1 R1, TS-DATA-1): the one generic parser of an outside value and of JSON text, never throwing.
import type { z } from 'zod';
import { parseJsonText } from '../json.ts';
import type { Result } from '../result.ts';
import { violationFromIssues, type ContractViolation } from './violation.ts';

/** Parses an outside value with `schema`: a value or a ContractViolation naming `schemaName`, never a throw. */
export const parseWith = <T>(
  schema: z.ZodType<T>,
  schemaName: string,
  raw: unknown,
): Result<T, ContractViolation> => {
  const parsed = schema.safeParse(raw);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: violationFromIssues(schemaName, parsed.error.issues) };
};

/** Parses JSON text, then the value: a syntax error is a violation with one issue at the root path. */
export const parseJson = <T>(
  text: string,
  schema: z.ZodType<T>,
  schemaName: string,
): Result<T, ContractViolation> => {
  const json = parseJsonText(text);
  if (!json.ok) {
    return {
      ok: false,
      error: { kind: 'contract', schema: schemaName, issues: [{ path: [], message: json.error }] },
    };
  }
  return parseWith(schema, schemaName, json.value);
};
