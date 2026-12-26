// What encode.lua writes for a value, for the tests of what reads it back. Test code only.
const entriesOf = (value: object): readonly (readonly [unknown, unknown])[] =>
  value instanceof Map ? [...value] : Object.entries(value);

/** A value in the marks of encode.lua. */
const written = (value: unknown): string => {
  if (value === null) {
    return 'Z';
  }
  if (value instanceof Array) {
    return `[${String(value.length)}:${value.map(written).join('')}`;
  }
  if (typeof value === 'boolean') {
    return value ? 'T' : 'F';
  }
  if (typeof value === 'number') {
    return `n${String(value)};`;
  }
  if (typeof value === 'string') {
    return `s${String(Buffer.byteLength(value))}:${value}`;
  }
  if (typeof value !== 'object') {
    throw new TypeError(`encode.lua writes no ${typeof value}`);
  }
  const pairs = entriesOf(value);
  const mark = value instanceof Map ? 'M' : '{';
  return `${mark}${String(pairs.length)}:${pairs.flat().map(written).join('')}`;
};

/** An answer of the engine in those marks. */
export const answered = (value: unknown): Buffer => Buffer.from(written({ ok: true, value }));
