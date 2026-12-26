// @layer unit. Several must lines through what the filters door answered for them (recorded byte for byte from the real one):
// a query that finds only the listings with every line. The ids are the site's own, PoB's dump of its lines holds each.
import { expect, it } from 'vitest';
import { recordedFilters } from '../market.testkit.ts';
import { mustAnyQueryOf, mustOf } from './query.ts';
import { siteStats } from './site.testkit.ts';

it.each(['poe1', 'poe2'] as const)(
  'each must line is asked for by its own filter at its own value, never by a total, %s',
  (game) => {
    const own = [
      ['+37% to Fire Resistance', 'explicit.stat_3372524247', 37],
      ['+30% to Cold Resistance', 'explicit.stat_4220027924', 30],
      ['+25% to Lightning Resistance', 'explicit.stat_1671376347', 25],
      ['+20% to Chaos Resistance', 'explicit.stat_2923486259', 20],
      ['+33 to Dexterity', 'explicit.stat_3261801346', 33],
      ['+21 to Strength', 'explicit.stat_4080418644', 21],
    ] as const;
    const asked = own.map(([text]) => text);
    const lookup = mustOf(asked, recordedFilters(game, 'mustLines'), siteStats(game));
    const must = lookup.ok ? lookup.must : [];
    const row = {
      ...{ game, slot: 'Gloves', category: 'armour.gloves', queryModsKey: 'Gloves' },
      types: ['Gloves'],
    } as const;

    expect(mustAnyQueryOf({ row, must, limits: { kind: 'later' }, cap: null }).query).toMatchObject(
      {
        stats: [{ type: 'and', filters: own.map(([, id, min]) => ({ id, value: { min } })) }],
      },
    );
  },
);
