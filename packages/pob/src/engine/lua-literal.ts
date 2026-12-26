// A plain value as Lua source text, so a request or a case table reaches Lua with no JSON reader there. Text becomes its UTF-8 bytes.

type Plain = string | number | boolean | readonly Plain[] | { readonly [key: string]: Plain };

// Lua has no numeral for these three.
const numeral = (value: number): string => {
  if (Number.isNaN(value)) {
    return '(0/0)';
  }
  if (Number.isFinite(value)) {
    return String(value);
  }
  return value < 0 ? '-math.huge' : 'math.huge';
};

const escaped = (c: string): string =>
  [...Buffer.from(c)].map((byte) => `\\${String(byte).padStart(3, '0')}`).join('');

const quoted = (text: string): string => `"${text.replaceAll(/[^ !#-[\]-~]/gu, escaped)}"`;

const field = ([key, value]: readonly [string, Plain]): string =>
  `[${quoted(key)}]=${toLua(value)}`;

/** Lua source that reads back as `value`. */
export const toLua = (value: Plain): string => {
  if (typeof value === 'string') {
    return quoted(value);
  }
  if (typeof value === 'number') {
    return numeral(value);
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  const items = value instanceof Array ? value.map(toLua) : Object.entries(value).map(field);
  return `{${items.join(',')}}`;
};
