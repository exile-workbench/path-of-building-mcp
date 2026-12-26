// @layer unit. The case table as Lua source: every kind of value, and bytes Lua would read as syntax.
import { describe, expect, it } from 'vitest';
import { toLua } from './lua-literal.ts';

describe('toLua', () => {
  it('writes a case with text, number, boolean and a list as a Lua table', () => {
    expect(toLua({ id: 'boss None', node: 42, steps: [{ option: 'x', value: false }] })).toBe(
      '{["id"]="boss None",["node"]=42,["steps"]={{["option"]="x",["value"]=false}}}',
    );
  });

  it('escapes a quote, a backslash, a line end and a digit after it, so the text reaches Lua as it is', () => {
    expect(toLua('a"b\\c\n1')).toBe(String.raw`"a\034b\092c\0101"`);
  });

  it('writes the UTF-8 bytes of a letter above ASCII', () => {
    expect(toLua('ö І')).toBe(String.raw`"\195\182 \208\134"`);
  });

  it('writes infinity and not-a-number as Lua computes them', () => {
    expect(toLua([Infinity, -Infinity, NaN])).toBe('{math.huge,-math.huge,(0/0)}');
  });
});
