// @layer unit. A stored listing in words, how old its price is, and why a handle gives none.
import { LeagueIdSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { DAY_MS, seenListing, stored } from '../market/listings/listings.testkit.ts';
import { bench as benchOf } from './commands.testkit.ts';

const MINUTE_MS = 60_000;

const bench = () => {
  const t = benchOf();
  const { folder, deps } = t.market;
  const text = async (args: unknown): Promise<string> => {
    const answer = await t.run('listing', args);
    return answer.ok ? answer.text : `${answer.code}: ${answer.message}`;
  };
  return { folder, store: deps.listings, text };
};

describe('listing', () => {
  it('prints when it was seen and names why a handle is refused', async () => {
    const { folder, store, text } = bench();
    const handle = await stored(store, seenListing());

    folder.advance(14 * MINUTE_MS);
    expect(await text({ item_id: handle })).toContain(
      'Asked by its seller: 1 divine, seen 2026-10-18 07:30 UTC, 14 minutes ago\n',
    );
    folder.advance(2 * MINUTE_MS);
    expect(await text({ id: handle })).toContain('16 minutes ago, may be sold\n');

    expect(await text({ item_id: 'L0123456789' })).toMatch(
      /^unknown-handle: No listing "L0123456789" is held: /u,
    );
    folder.advance(7 * DAY_MS);
    expect(await text({ item_id: handle })).toMatch(
      /^unknown-handle: The listing "L[0-9a-f]{10}" expired, it was last seen 2026-10-18 07:30 UTC/u,
    );
    folder.held.set(`${handle}.json`, '{"handle":');
    expect(await text({ item_id: handle })).toMatch(
      /^unknown-handle: The file of the listing "L[0-9a-f]{10}" is broken: /u,
    );
  });

  it('shows the item, its game and league and the link of its search', async () => {
    const { store, text } = bench();
    const seen = seenListing();
    const handle = await stored(store, seen);

    const lines = (await text({ item_id: handle })).split('\n');

    expect(lines).toEqual([
      'Apocalypse Visor, Jade Tiara (rare, item level 56)',
      '  - explicit: 26% increased Energy Shield',
      '  - explicit: +38 to maximum Life',
      '  - explicit: 12% increased Rarity of Items found',
      '  - explicit: 6.1 Life Regeneration per second',
      'Asked by its seller: 1 divine, seen 2026-10-18 07:30 UTC, just now',
      'Path of Exile 2, league Forbidden Rites, listed 2026-10-18T07:19:17Z',
      `The search that found it: https://trade.example/trade2/search/poe2/Forbidden%20Rites/${seen.queryId}`,
    ]);
  });

  it('shows every kind of line, the states and the properties of an item of PoE1 of another league', async () => {
    const { store, text } = bench();
    const item = {
      typeLine: 'Ruby Flask',
      corrupted: true,
      duplicated: true,
      identified: false,
      properties: [
        { name: 'Lasts {0} Seconds', values: [['8.00', 0]] },
        { name: 'Quality', values: [['+20%', 1]] },
      ],
      grantedSkills: [{ name: 'Grants Skill', values: [['Level 18 [Discipline]', 25]] }],
      utilityMods: ['+50% to Fire Resistance'],
      madeUpMods: ['a line of a list of its own'],
      craftedMods: [{ neither: 'shape' }],
    };
    const league = LeagueIdSchema.parse('Standard');
    const handle = await stored(store, seenListing({ item, league }, 'poe1'));

    const shown = await text({ item_id: handle });

    expect(shown).toContain(
      [
        'Ruby Flask (not identified, corrupted, mirrored)',
        '  - Lasts 8.00 Seconds',
        '  - Quality: +20%',
        '  - Grants Skill: Level 18 Discipline',
        '  - utility: +50% to Fire Resistance',
        '  - madeUp: a line of a list of its own',
        '  - crafted: these lines cannot be read',
      ].join('\n'),
    );
    expect(shown).toContain('Path of Exile 1, league Standard');
  });

  it('puts the reason the guide was skipped first, and refuses an empty one', async () => {
    const { store, text } = bench();
    const handle = await stored(store, seenListing());

    expect(await text({ item_id: handle, skip_guide: 'his own pick' })).toMatch(
      /^The guide's item was left out by the caller: his own pick\nApocalypse Visor/u,
    );
    expect(await text({ item_id: handle, skip_guide: '  ' })).toMatch(/^bad-arguments: /u);
  });

  it('that cannot be read now is not called unknown', async () => {
    const { folder, store, text } = bench();
    const handle = await stored(store, seenListing());
    folder.failing.add('readBytes');

    expect(await text({ item_id: handle })).toMatch(
      /^file-unreadable: .* cannot be read now: EBUSY/u,
    );
  });
});
