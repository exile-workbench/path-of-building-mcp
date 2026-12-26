// @layer unit. S41 R3, R14: `measure` joined with the real comparing, so a row is judged by the changes it was measured with.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { groupWith, notesWith, withSide } from '../compare/compare.testkit.ts';
import { lossesOf } from '../compare/difference.ts';
import { followSources } from '../compare/sources-follow.ts';
import { whyOf } from '../compare/why-zero.ts';
import { createMeasure } from './measure.ts';

describe('a row with another main skill', () => {
  it('that the caller chose is no break, and its damage names both skills', async () => {
    const groups = [groupWith(['Lightning Arrow']), groupWith(['Whirling Slash'], { position: 2 })];
    const base = withSide(corpusState('p2-made-two-sets'), { facts: { skillGroups: groups } });
    const after = corpusState('p2-made-two-sets', 'main skill Whirling Slash on weapon set 2');
    const measure = createMeasure({
      ask: async (_, { changes }) =>
        Promise.resolve({
          ok: true,
          value: { base, after: changes.length === 0 ? base : after, notes: notesWith() },
        }),
      differing: (a, b) => [...a.keys()].filter((name) => !Object.is(a.get(name), b.get(name))),
      prepare: followSources,
      describe: (game, compared) => ({ ...lossesOf(game, compared), ...whyOf(game, compared) }),
    });
    const changes = [{ kind: 'main-skill', group: 2, skill: 1 }] as const;
    const answer = await measure({
      ...{ build: buildOf('poe2'), options: [], signal: new AbortController().signal },
      candidates: [{ name: 'the other skill', changes, marks: [] }],
    });
    const row = answer.ok ? answer.value.rows[0] : undefined;

    expect(row?.status).toBe('measured');
    expect(row?.losses.filter(({ kind }) => kind === 'skill')).toEqual([]);
    expect(row?.assumed).toEqual([
      'main skill: Lightning Arrow, now Whirling Slash',
      'weapon set: 1, now 2',
    ]);
    expect(row?.columns[0]?.label).toMatch(/^Lightning Arrow, .*, now Whirling Slash, /u);
  });
});
