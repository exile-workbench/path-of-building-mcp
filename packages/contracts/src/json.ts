// parseJsonText: the one home of JSON.parse (TS-DATA-1). Text in, an unknown value or the syntax error's message out, never a throw.
import type { Result } from './result.ts';

const refused = (error: string): Result<unknown, string> => ({ ok: false, error });

/** Parses JSON text into an unknown value; a syntax error is a refusal carrying its message. */
export const parseJsonText = (text: string): Result<unknown, string> => {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch (e) {
    return refused(e instanceof Error ? e.message : String(e));
  }
};
