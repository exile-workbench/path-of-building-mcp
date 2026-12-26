// @layer module. S40 R20: both source tables against PoB's own data files, so a new pin that renames a skill, an option or a line turns red here.
import type { Game } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { readPob } from './pob-files.testkit.ts';
import { SOURCES_POE1 } from './sources-poe1.ts';
import type { SourceRule } from './source-rule.ts';
import { SOURCES_POE2 } from './sources-poe2.ts';

type PobGem = { readonly name: string; readonly tags: ReadonlySet<string> };

const gemsOfPob = (game: Game): readonly PobGem[] =>
  readPob(game, 'Data/Gems.lua')
    .split('\n\t["')
    .slice(1)
    .map((block) => ({
      name: /\n\t\tname = "([^"]+)"/.exec(block)?.[1] ?? '',
      tags: new Set(
        (block.split('tags = {')[1]?.split('}')[0] ?? '')
          .split(/ = true,\s*/)
          .map((tag) => tag.trim()),
      ),
    }));

const linesOfPob = (game: Game): ReadonlySet<string> =>
  new Set(
    Array.from(
      readPob(game, 'Data/ModCache.lua').matchAll(/^c\["([^"]*)"\]=/gm),
      ([, line]) => line ?? '',
    ),
  );

const namesIn = (...lists: readonly (string | undefined)[]): readonly string[] =>
  lists.flatMap((names) => names?.split(', ') ?? []);

describe.each([
  { game: 'poe2', table: SOURCES_POE2 },
  { game: 'poe1', table: SOURCES_POE1 },
] as const)('the source table of $game', ({ game, table }) => {
  const rows: readonly (readonly [string, SourceRule])[] = Object.entries(table);

  it('holds only options PoB has', () => {
    const text = readPob(game, 'Modules/ConfigOptions.lua');
    const known = new Set(Array.from(text.matchAll(/var = "(\w+)"/g), ([, name]) => name));
    const asked = rows.flatMap(([name, { needs }]) =>
      needs === undefined ? [name] : [name, needs],
    );
    expect(asked.filter((name) => !known.has(name))).toEqual([]);
    expect(known.size).toBeGreaterThan(400);
  });

  it('names only skills and supports PoB has', () => {
    const gems = gemsOfPob(game);
    const supports = new Set(gems.filter(({ tags }) => tags.has('support')).map((g) => g.name));
    const skills = new Set(gems.filter(({ tags }) => !tags.has('support')).map((g) => g.name));
    const askedSkills = rows.flatMap(([, rule]) => namesIn(rule.gems, rule.maybeGems));
    const askedSupports = rows.flatMap(([, rule]) => namesIn(rule.supports, rule.stoppedBy));
    expect(askedSkills.filter((name) => !skills.has(name))).toEqual([]);
    expect(askedSupports.filter((name) => !supports.has(name))).toEqual([]);
  });

  it("holds patterns that take their example, and the example is a line of PoB's", () => {
    const lines = new Set([...linesOfPob('poe1'), ...linesOfPob('poe2')]);
    const patterns = rows.flatMap(([, rule]) => [
      ...(rule.lines ?? []),
      ...(rule.maybeLines ?? []),
      ...(rule.forbids ?? []),
    ]);
    expect(patterns.filter(({ pattern, example }) => !pattern.test(example))).toEqual([]);
    expect(patterns.filter(({ example }) => !lines.has(example))).toEqual([]);
  });

  it.each([
    { element: 'lightning', row: 'conditionEnemyShocked' },
    { element: 'fire', row: 'conditionEnemyIgnited' },
    { element: 'cold', row: 'conditionEnemyChilled' },
  ])(
    'knows every $element attack and spell of PoB, so $row never misses one',
    ({ element, row }) => {
      const known = new Set(namesIn(table[row]?.gems, table[row]?.maybeGems));
      const skills = gemsOfPob(game).filter(
        ({ name, tags }) =>
          tags.has(element) &&
          (tags.has('attack') || tags.has('spell')) &&
          !['support', 'minion', 'curse', 'mark'].some((tag) => tags.has(tag)) &&
          // Auras of resistance: no hit, no damage.
          !/^(?:Purity|Vaal Impurity) of /.test(name),
      );
      expect(skills.filter(({ name }) => !known.has(name)).map(({ name }) => name)).toEqual([]);
      expect(skills.length).toBeGreaterThan(40);
    },
  );
});

it.each([
  ['25% chance to Intimidate Enemies for 4 seconds on Hit', true, true],
  ['Intimidate Enemies on Block for 4 seconds', false, true],
  ['20% increased effect of Intimidate', false, false],
])('takes "%s" as what intimidates an enemy: %s, or may: %s', (line, gives, may) => {
  const { lines = [], maybeLines = [] } = SOURCES_POE2['conditionEnemyIntimidated'] ?? {};
  expect(lines.some(({ pattern }) => pattern.test(line))).toBe(gives);
  expect(maybeLines.some(({ pattern }) => pattern.test(line))).toBe(may);
});
