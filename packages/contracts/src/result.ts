// The one Result type of the repo (ADR-0003, TS-ERR-1): an expected refusal is a value, a bug is a thrown Error.
export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
