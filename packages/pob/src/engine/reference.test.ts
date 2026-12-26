// @layer unit. C4 of the corpus spec and S41 R3: equal outputs, and the files of the reference builds as they are read.
import { describe, expect, it } from 'vitest';
import type { PobValue } from './protocol.ts';
import { differingOutputs, readReferences, sameOutputs } from './reference.ts';

const of = (values: Readonly<Record<string, PobValue>>) => new Map(Object.entries(values));

describe('equal outputs', () => {
  it.each([
    [{ Life: 1e9 }, { Life: 1e9 + 0.9 }, []],
    [{ Life: 1e9 }, { Life: 1e9 + 1.1 }, ['Life']],
    [{ Life: 0 }, { Life: -0 }, []],
    [{ Life: 0 }, {}, ['Life']],
    [{}, { Mana: 0, Life: 0 }, ['Life', 'Mana']],
    [{ Life: Infinity }, { Life: Infinity }, []],
    [{ Life: Infinity }, { Life: 5 }, ['Life']],
    [{ Life: Infinity }, { Life: -Infinity }, ['Life']],
    [{ Life: NaN }, { Life: NaN }, []],
    [{ Life: NaN }, { Life: 1 }, ['Life']],
    [{ Life: 1 }, { Life: true }, ['Life']],
    [{ Life: 1 }, { Life: '1' }, ['Life']],
  ])('%o and %o differ in %o', (a, b, names) => {
    expect(differingOutputs(of(a), of(b))).toEqual(names);
    expect(sameOutputs(of(a), of(b))).toBe(names.length === 0);
  });
});

describe('the reference files', () => {
  const files = (outputs: unknown) => (file: string) =>
    file.endsWith('.xml') ? `<${file}/>` : JSON.stringify({ build: 'a', outputs });

  it('give each game its build and its outputs, the words of the corpus as numbers', () => {
    const { poe1, poe2 } = readReferences(
      files({ Life: 7, Max: 'inf', Min: '-inf', None: 'nan', On: true, Kind: 'mean' }),
    );

    expect([poe1.xml, poe2.xml]).toEqual(['<poe1.xml/>', '<poe2.xml/>']);
    expect([...poe2.outputs]).toEqual([
      ['Life', 7],
      ['Max', Infinity],
      ['Min', -Infinity],
      ['None', NaN],
      ['On', true],
      ['Kind', 'mean'],
    ]);
  });

  it('of another shape are refused by name', () => {
    expect(() => readReferences(files({ Life: null }))).toThrow('poe1.json');
  });
});
