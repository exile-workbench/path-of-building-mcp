// @layer unit. S43 AC43, R37, R37a: what each piece is worth, in the fewest words: what can be got first, then what their config assumes. The numbers are a pair of the corpus.
import { describe, expect, it } from 'vitest';
import type { Column, MeasuredRow } from '../measure/row.ts';
import { triedCase } from './compare.testkit.ts';
import { lossesOf } from './difference.ts';
import { bestRows, pieceRows } from './piece-table.ts';
import type { Piece, Pieces } from './piece.ts';
import { whyOf } from './why-zero.ts';

const TRIED = triedCase('p2-made-two-sets', 'equip a ring');

const computed = (value: number) => ({ kind: 'computed', value }) as const;
const damage = (to: number): Column => ({
  ...{ stat: 'CombinedDPS', label: 'Damage', weight: 1, baseIsZero: false },
  ...{ from: computed(1000), to: computed(to), relative: to / 1000 - 1 },
});

const row = (name: string, score: number, over: Partial<MeasuredRow> = {}): MeasuredRow => ({
  ...{ name, changes: [], marks: [], reason: null, columns: [damage(1000 + 1000 * score)] },
  ...{ ...lossesOf('poe2', TRIED), ...whyOf('poe2', TRIED) },
  ...{ losses: [], notRead: [], assumed: [], ...over },
  ...{ path: null, points: null, pointsSpare: null },
  ...{ status: 'measured', score, figure: score },
});

const FROM_CONFIG = /^(?:Config|Typed)/u;
const piecesNamed = (...names: readonly string[]): Pieces => ({
  ...{ onlyMine: [], onlyTheirs: [], lacks: [], notCarried: [] },
  pieces: names.map((name): Piece => ({
    ...{ name, changes: [], about: name === 'big' ? ['Two copies of one unique: x'] : [] },
    from: FROM_CONFIG.test(name) ? 'config' : 'build',
  })),
});
const ALL = { show: Infinity, flasksOn: [] } as const;

const BREAKS = {
  ...({ what: 'Strength', kind: 'requirement', breaks: true } as const),
  ...{ from: computed(10), to: computed(-5) },
} as const;

describe('the pieces', () => {
  it('that can be got stand before what their config assumes, each block the biggest first', () => {
    const rows = [
      row('Config Shocked?', 0.9),
      row('small', 0.01),
      row('Typed', 1),
      row('big', 0.2),
    ];
    const text = pieceRows(piecesNamed('small', 'big', 'Config Shocked?', 'Typed', 'late'), rows, {
      ...{ show: Infinity, flasksOn: [{ slot: 'Charm 2', name: 'Ruby Charm', on: false }] },
    });

    expect(text.filter((line) => line !== '')).toEqual([
      expect.stringMatching(/^What you can take from theirs, 2 of 3 done.*do not add up/u),
      expect.stringContaining('then Damage, as yours has it and with the piece'),
      '- +20%: big: 1,000 to 1,200 (+20%); Two copies of one unique: x',
      '- +1%: small: 1,000 to 1,010 (+1%)',
      expect.stringMatching(/^What their config assumes, yours does not, 2 of 2 done/u),
      '- +100%: Typed: 1,000 to 2,000 (+100%)',
      '- +90%: Shocked?: 1,000 to 1,900 (+90%)',
      '- not measured: Ruby Charm (Charm 2) is on there',
    ]);
  });

  it('have a long line PoB leaves out cut after its first words, with how many more lines there are', () => {
    const notRead = ['Rake: one two three four five six seven eight nine', 'Rake: ten'];
    const text = pieceRows(piecesNamed('small'), [row('small', 0.01, { notRead })], ALL);

    expect(text.at(-1)).toMatch(
      /; PoB leaves out: one two three four five six seven eight \.\.\. and 1 more$/u,
    );
  });

  it('take a second line only for what breaks, and none of a config value', () => {
    const rows = [row('big', 0.2, { losses: [BREAKS] }), row('Typed', 0.1, { losses: [BREAKS] })];
    const text = pieceRows(piecesNamed('big', 'Typed'), rows, ALL);
    const lines = text.filter((line) => line.includes('BREAKS')).map((line) => line.split('\n'));

    expect(lines).toEqual([
      [expect.stringMatching(/^- \+20%: big/u), '   BREAKS Strength from 10 to -5'],
      [expect.stringMatching(/^- \+10%: Typed.*; BREAKS Strength from 10 to -5$/u)],
    ]);
  });

  it('that cannot be worn now stand apart with the missing amounts', () => {
    const missing = [{ what: 'level', need: 80, have: 70 }] as const;
    const high = row('high', 0.9, { wearable: { ok: false, missing } });
    const text = pieceRows(piecesNamed('high', 'small'), [high, row('small', 0.01)], ALL);

    expect(text.slice(3)).toEqual([
      expect.stringContaining('small: '),
      'Cannot be worn now, so apart from the others:',
      expect.stringMatching(/high: .*; needs level 80, not 70$/u),
    ]);
  });

  it('that moved no output are names under their reason, the last of their block', () => {
    const still = (name: string): MeasuredRow =>
      row(name, 0, { columns: [damage(1000)], moved: [], zero: { code: 'not-read', text: name } });
    const rows = [still('a'), still('b'), row('small', -0.01)];

    expect(pieceRows(piecesNamed('a', 'b', 'small'), rows, ALL).slice(3)).toEqual([
      expect.stringContaining('small: '),
      '- no output moved, PoB does not read it, so what it is worth is not known: a; b',
    ]);
  });

  it('beyond the ones that are shown are counted', () => {
    const rows = [row('small', 0.01), row('big', 0.2)];
    const text = pieceRows(piecesNamed('small', 'big'), rows, { ...ALL, show: 1 });

    expect(text.at(-1)).toContain('Not shown: 1 more pieces');
    expect(text.join('\n')).not.toContain('small');
  });
});

describe('the first line', () => {
  const names = ['small', 'big', 'mid', 'low', 'Typed'];

  it('names the best three that can be got, and never a config value', () => {
    const rows = [
      ...[row('Typed', 5), row('small', 0.01), row('mid', 0.1), row('low', 0.001)],
      row('big', 0.2, { losses: [BREAKS] }),
    ];

    expect(bestRows(piecesNamed(...names), rows)).toEqual([
      'Worth most to take from theirs, each alone: big, +20%, it BREAKS something; mid, +10%; small, +1%',
    ]);
  });

  it('names beside them the best one without a score, which stands first of its kind', () => {
    const unscored = (name: string, gain: number): MeasuredRow => ({
      ...{ ...row(name, gain), status: 'not-modelled', score: null },
      notRead: ['spear: Create a Fragment'],
    });
    const rows = [unscored('low', 0.1), unscored('big', 0.35), row('small', 0.01)];

    expect(bestRows(piecesNamed(...names), rows)).toEqual([
      'Worth most to take from theirs, each alone: small, +1%',
      'Without a score, as PoB does not count all of it, the most by what it counts: big: 1,000 to 1,350 (+35%)',
    ]);
    const text = pieceRows(piecesNamed('small', 'low', 'big'), rows, ALL).slice(3);
    expect(text.map((line) => line.split(': ')[1])).toEqual(['small', 'big', 'low']);
  });

  it('says it when nothing is better, and is silent with no piece', () => {
    expect(bestRows(piecesNamed(...names), [row('Typed', 5), row('small', -0.01)])).toEqual([
      'Nothing of theirs with a score is better on yours alone. The closest: small, -1%',
    ]);
    expect(bestRows(piecesNamed('Typed'), [row('Typed', 5)])).toEqual([]);
  });
});

it('tells which numbers stand after a piece the Squire wears', () => {
  const slot = 'Squire Gloves';
  const his = row('his', 0.5, {
    changes: [{ kind: 'empty', slot }],
    columns: [{ ...damage(1500), stat: 'Squire.CombinedDPS', label: 'His damage' }],
  });
  const text = pieceRows(piecesNamed('small', 'his'), [his, row('small', 0.01)], ALL);
  expect(text[2]).toContain('then Damage, as yours has it');
  expect(text[3]).toBe('Of a piece the Squire wears: then His damage');
});
