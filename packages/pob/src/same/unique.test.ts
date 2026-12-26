// @layer module. S43 R39, AC29, SC9.4: two copies of one unique are compared line by line after PoB's own cleaning on both sides.
import { describe, expect, it } from 'vitest';
import { xmlOf } from '../../test/corpus.testkit.ts';
import { effectiveLines } from './item-lines.ts';
import { compareCopies } from './unique.ts';

const amulet = (...lines: readonly string[]): string =>
  [
    'Rarity: UNIQUE',
    'Maelström Heart',
    'Onyx Amulet',
    'Item Level: 84',
    'Implicits: 1',
    ...lines,
  ].join('\n');
const IMPLICIT = '{range:0.5}+(10-16) to all Attributes';

const differ = (...lines: readonly (readonly [string | null, string | null])[]): unknown => ({
  kind: 'lines-differ',
  lines: lines.map(([mine, theirs]) => ({ mine, theirs })),
});
const SAME = { kind: 'the-same-lines' } as const;

describe('two copies of one unique', () => {
  it('name the rolls that differ, or the same lines', () => {
    const mine = amulet(
      IMPLICIT,
      '{range:0.2}(10-20)% increased Damage',
      '+12% to Fire Resistance',
    );
    const theirs = amulet(
      IMPLICIT,
      '{range:1}(10-20)% increased Damage',
      '+12% to Fire Resistance',
    );
    expect(compareCopies('poe2', mine, theirs)).toStrictEqual(
      differ(['12% increased Damage', '20% increased Damage']),
    );

    // Another dash, a colour, spaces, a blank line, the tags and the roll written out: PoB reads one item.
    const copied = mine
      .replace('Maelström', 'Maelstrom')
      .replace('Item Level: 84', 'Unique ID: 7\r\nItem Level: 12')
      .replace('{range:0.2}(10-20)%', '{tags:damage} 12%')
      .replace('+12% to Fire', '\n  <red>+12% to Fire');
    expect(copied).not.toBe(mine);
    // A zero width space is nothing to PoB 1 and three unknown bytes to PoB 2.
    expect(compareCopies('poe2', mine, copied.replace('<red>', '<red>\u{200B}'))).toStrictEqual(
      differ(['+12% to Fire Resistance', null], [null, '???+12% to Fire Resistance']),
    );
    expect(compareCopies('poe1', mine, copied.replace('<red>', '<red>\u{200B}'))).toStrictEqual(
      SAME,
    );
    expect(compareCopies('poe2', mine, copied)).toStrictEqual(SAME);
  });

  it('count the lines of the chosen variant alone', () => {
    const catalog = (chosen: string): string =>
      [
        'Rarity: UNIQUE',
        'Maelstrom Heart',
        'Onyx Amulet',
        'Variant: Pre 3.0',
        'Variant: Current',
        chosen,
        'Implicits: 0',
        '{variant:1}+50 to maximum Life',
        '{variant:2}+80 to maximum Life',
        '+1 to Level of all Skills',
      ].join('\n');
    const bought = [
      'Rarity: UNIQUE',
      'Maelstrom Heart',
      'Onyx Amulet',
      'Implicits: 0',
      '+80 to maximum Life',
      '+1 to Level of all Skills',
    ].join('\n');
    expect(compareCopies('poe1', catalog('Selected Variant: 2'), bought)).toStrictEqual(SAME);
    expect(compareCopies('poe1', catalog('League: Heist'), bought)).toStrictEqual(SAME);
    expect(compareCopies('poe1', catalog('Selected Variant: 1'), bought)).toStrictEqual(
      differ(['+50 to maximum Life', '+80 to maximum Life']),
    );
  });

  it('name a crafted line, a corruption and a socketed rune as lines only one has', () => {
    const plain = amulet(IMPLICIT, '+12% to Fire Resistance');
    const worked = amulet(
      IMPLICIT,
      '+12% to Fire Resistance',
      '{crafted}+9 to Strength',
      'Corrupted',
    );
    expect(compareCopies('poe1', plain, worked)).toStrictEqual(
      differ([null, '+9 to Strength'], [null, 'Corrupted']),
    );
    expect(
      compareCopies('poe2', plain, plain.replace('Item Level: 84', 'Rune: Iron Rune')),
    ).toStrictEqual(differ([null, 'Rune: Iron Rune']));
  });

  it('reads ranges as PoB does: negative ones, two in one line, and none written as the middle', () => {
    const lines = effectiveLines(
      'poe1',
      amulet(
        '{range:0}-(10-5)% to Cold Resistance',
        '{range:1}(-20--10)% increased Mana Cost',
        '{range:0.5}Adds (1-3) to (10-20) Fire Damage',
        '(1.5-2.5)% of Life Regenerated per second',
        '15(10-20)% increased Attack Speed',
        'Maximum Quality is 47(40)%',
      ),
    );
    expect(lines.map(({ shown }) => shown)).toStrictEqual([
      '-10% to Cold Resistance',
      '10% reduced Mana Cost',
      'Adds 2 to 15 Fire Damage',
      '2% of Life Regenerated per second',
      '15% increased Attack Speed',
      'Maximum Quality is 47%',
    ]);
  });

  it('are told apart from two other items, and each unique of a corpus build is a copy of itself', () => {
    const mine = amulet(IMPLICIT);
    expect(compareCopies('poe2', mine, mine.replace('Heart', 'Star'))).toStrictEqual({
      kind: 'other-items',
      mine: 'Maelstrom Heart, Onyx Amulet',
      theirs: 'Maelstrom Star, Onyx Amulet',
    });
    const uniques = [...xmlOf('p1-cospri-coc').matchAll(/Rarity: UNIQUE[^<]+/gu)].map(
      ([text]) => text,
    );
    expect(uniques.length).toBeGreaterThan(5);
    for (const text of uniques) {
      expect(effectiveLines('poe1', text).length, text).toBeGreaterThan(0);
      expect(compareCopies('poe1', text, text), text).toStrictEqual(SAME);
    }
  });
});
