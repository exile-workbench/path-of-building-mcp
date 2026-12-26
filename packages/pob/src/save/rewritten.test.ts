// @layer unit. S43 R26, E12: the lines PoB rewrote in the items no change touched, and nothing about the items that were changed.
import { describe, expect, it } from 'vitest';
import { rewrittenLines } from './rewritten.ts';

const item = (id: string, name: string, ...lines: readonly string[]): string =>
  `<Item id="${id}">\n\t\t\tRarity: RARE\n${name}\nCobalt Jewel\nImplicits: 0\n${lines.join('\n')}\n</Item>`;
const build = (...items: readonly string[]): string =>
  `<PathOfBuilding><Items activeItemSet="1">${items.join('')}<ItemSet id="1"><Slot name="Ring 1" itemId="1"/><Slot name="Ring 2" itemId="1"/><Slot name="Belt" itemId="2"/></ItemSet></Items><Tree activeSpec="1"><Spec nodes="7960"><Sockets><Socket nodeId="7960" itemId="3"/></Sockets></Spec></Tree></PathOfBuilding>`;

const BEFORE = build(
  item('1', 'Storm Bliss', '+(10–20) to maximum Life', 'Gain 9 Life per Enemy Killed'),
  item('2', 'Kraken Tether', '+30 to Strength'),
  item('3', 'Dread Eye', '+12 to Dexterity'),
  item('4', 'Lost Star', '+1 to Intelligence'),
);

describe('the lines PoB rewrote', () => {
  it('are named with their item, and what its cleaning and its way of writing change is none', () => {
    const after = build(
      item(
        '1',
        'Storm Bliss',
        '{range:0.5}+(10-20) to maximum Life',
        '{custom}Gain 7 Life per Enemy Killed',
      ),
      item('2', 'Kraken Tether', 'LevelReq: 5', '+30 to Strength').replace(
        'Implicits: 0\nLevelReq: 5',
        'LevelReq: 5\nImplicits: 0',
      ),
      item('3', 'Dread Eye').replace('Implicits', 'Limited to: 1\nImplicits'),
    );
    expect(rewrittenLines(BEFORE, after, [])).toStrictEqual([
      {
        item: 'Storm Bliss, Cobalt Jewel',
        places: 'Ring 1, Ring 2',
        mine: 'Gain 9 Life per Enemy Killed',
        theirs: 'Gain 7 Life per Enemy Killed',
      },
      {
        item: 'Dread Eye, Cobalt Jewel',
        places: 'Jewel 7960',
        mine: '+12 to Dexterity',
        theirs: null,
      },
      // PoB drops an item whose base it does not know.
      {
        item: 'Lost Star, Cobalt Jewel',
        places: '',
        mine: 'Lost Star, Cobalt Jewel',
        theirs: null,
      },
    ]);
  });

  it('leave out the items of a touched slot or socket, the old one and the new one', () => {
    const after = build(
      item('1', 'Storm Bliss', '+(10-20) to maximum Life', 'Gain 9 Life per Enemy Killed'),
      item('2', 'Kraken Tether', '+99 to Strength'),
      item('3', 'Dread Eye', '+99 to Dexterity'),
      item('4', 'Lost Star', '+1 to Intelligence'),
      item('5', 'New Belt', '+50 to Strength'),
    ).replace('name="Belt" itemId="2"', 'name="Belt" itemId="5"');
    expect(rewrittenLines(BEFORE, after, ['Belt', 'Jewel 7960'])).toStrictEqual([]);
    expect(rewrittenLines(BEFORE, after, ['Belt']).map(({ places }) => places)).toStrictEqual([
      'Jewel 7960',
    ]);
  });
});
