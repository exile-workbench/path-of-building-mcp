// The partial view of an agent schema (S1 R28): every member optional, as a pricer contract case pins only the members it lists.

/** A schema's `.partial()` output: each member may be absent, its type unchanged when present. */
export type PartialView<T> = { readonly [K in keyof T]?: T[K] | undefined };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A copy of a contract case with its top-level `comment` removed; any other value is returned as it is. */
export const withoutComment = (value: unknown): unknown =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'comment'))
    : value;
