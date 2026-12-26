// @layer unit. S42 R27, AC36: a handle follows the item and not its price, what is kept and for how long, and what a file that went wrong answers.
import { ListingIdSchema, MoneySchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { corpusState } from '../../answers/answers.testkit.ts';
import { createItemStore } from '../../items/items.ts';
import { DAY_MS, listingsFolder, seenListing, START_MS, stored } from './listings.testkit.ts';
import { listingSource, MAX_LISTINGS } from './store.ts';

const FIVE = MoneySchema.parse({ amount: 5, currency: 'divine' });
const idOf = (at: number) => ListingIdSchema.parse(`made${String(at)}`);

describe('the listing store', () => {
  it('keeps a handle over a new price, changes it with the item and drops the longest unseen', async () => {
    const folder = listingsFolder();
    const store = folder.start();
    const seen = seenListing();
    const first = await stored(store, seen);

    // The seller's price stands inside the item too.
    const dearer = {
      ...seenListing({ price: FIVE, seenAtMs: START_MS + 1000 }),
      item: { ...seen.item, note: '~b/o 5 divine', verified: false },
    };
    const again = await stored(store, dearer);
    const changed = await stored(store, { ...seen, item: { ...seen.item, corrupted: true } });

    expect(first).toMatch(/^L[0-9a-f]{10}$/u);
    expect(again).toBe(first);
    expect(await store.get(first)).toMatchObject({
      kind: 'listing',
      listing: { price: FIVE, seenAtMs: START_MS + 1000 },
    });
    expect(changed).not.toBe(first);

    folder.advance(6 * DAY_MS);
    const late = await stored(store, {
      ...seen,
      listingId: idOf(1),
      seenAtMs: START_MS + 6 * DAY_MS,
    });
    folder.advance(2 * DAY_MS);
    await stored(store, { ...seen, listingId: idOf(2), seenAtMs: START_MS + 8 * DAY_MS });

    expect(await store.get(first)).toEqual({ kind: 'unknown' });
    expect(await store.get(changed)).toEqual({ kind: 'unknown' });
    expect(await store.get(late)).toMatchObject({ kind: 'listing' });
  });

  it('holds 2,000 and takes the longest unseen away for one more, after a restart too', async () => {
    const folder = listingsFolder();
    const before = folder.start();
    const handles: string[] = [];
    const seen = seenListing();
    for (let at = 0; at < MAX_LISTINGS; at += 1) {
      const item = { typeLine: 'Gold Ring', ilvl: at };
      handles.push(
        await stored(before, { ...seen, listingId: idOf(at), item, seenAtMs: START_MS + at }),
      );
    }
    const [oldest = '', next = '', third = ''] = handles;
    await stored(
      before,
      seenListing({
        listingId: idOf(0),
        item: { typeLine: 'Gold Ring', ilvl: 0 },
        seenAtMs: START_MS + MAX_LISTINGS,
      }),
    );
    expect(folder.held.size).toBe(MAX_LISTINGS);

    const after = folder.start();
    await stored(after, seenListing({ listingId: idOf(MAX_LISTINGS), seenAtMs: START_MS + 9999 }));

    expect(folder.held.size).toBe(MAX_LISTINGS);
    expect(await after.get(next)).toEqual({ kind: 'unknown' });
    // Seen again since, so it is not the longest unseen any more.
    expect(await after.get(oldest)).toMatchObject({ kind: 'listing' });
    expect(await after.get(third)).toMatchObject({ kind: 'listing' });
  });

  it('keeps the newer price when an older look is stored after it', async () => {
    const store = listingsFolder().start();
    const handle = await stored(store, seenListing({ price: FIVE }));

    const older = await stored(store, seenListing({ seenAtMs: START_MS - 1000 }));

    expect(older).toBe(handle);
    expect(await store.get(handle)).toMatchObject({ listing: { price: FIVE, seenAtMs: START_MS } });
  });

  it('tells an expired, a broken and an unreadable file from a handle it never had', async () => {
    const folder = listingsFolder();
    const store = folder.start();
    const handle = await stored(store, seenListing());
    const whole = folder.held.get(`${handle}.json`) ?? '';

    folder.held.set(`${handle}.json`, whole.slice(0, 40));
    expect(await store.get(handle)).toEqual({
      kind: 'broken',
      reason: 'it holds no stored listing',
    });
    folder.held.set('L0000000000.json', whole);
    expect(await store.get('L0000000000')).toMatchObject({ kind: 'broken' });
    expect(await folder.start().broken()).toHaveLength(2);

    expect(await store.get(await stored(store, seenListing()))).toMatchObject({ kind: 'listing' });
    folder.failing.add('readBytes');
    expect(await store.get(handle)).toEqual({ kind: 'unreadable', reason: 'EBUSY' });
    folder.failing.clear();
    folder.advance(7 * DAY_MS + 1);
    expect(await store.get(handle)).toEqual({ kind: 'expired', seenAtMs: START_MS });
    expect(await store.get(String.raw`..\builds\b0123456789ab`)).toEqual({ kind: 'unknown' });
    expect(await store.get(handle.toLowerCase())).toEqual({ kind: 'unknown' });
  });

  it('stores nothing and says why when the disk refuses, and the next call stores it', async () => {
    const folder = listingsFolder();
    const store = folder.start();
    folder.failing.add('replaceFile');

    expect(await store.put(seenListing())).toEqual({
      ok: false,
      error: 'the listing cannot be stored now: EBUSY',
    });
    folder.failing.clear();

    expect(await store.put(seenListing())).toMatchObject({ ok: true });
    expect([...folder.held.keys()].filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('holds no name of a seller', async () => {
    const folder = listingsFolder();
    await stored(folder.start(), seenListing());

    expect([...folder.held.values()].join('')).not.toContain('Seller35');
  });
});

describe('the source of the ids that begin with L', () => {
  it('gives the text of a held one, refuses one of another game and names why one is unknown', async () => {
    const folder = listingsFolder();
    const store = folder.start();
    const items = createItemStore({
      files: {
        ...folder.files,
        fileStamp: async () => Promise.resolve({ sizeBytes: 0, modifiedAtMs: 0 }),
      },
      dir: 'D:\\data\\pob\\items',
    });
    items.registerSource(
      'L',
      listingSource({ listings: store, nowMs: folder.nowMs }, async ({ item }) =>
        Promise.resolve({ ok: true, value: `text of ${String(item['typeLine'])}` }),
      ),
    );
    const build = { facts: corpusState('p2-made-two-sets').facts, game: 'poe2' } as const;
    const mine = await stored(store, seenListing());
    const other = await stored(store, seenListing({}, 'poe1'));

    expect(await items.find(mine, build)).toEqual({ ok: true, value: 'text of Jade Tiara' });
    expect(await items.find(other, build)).toMatchObject({
      error: {
        code: 'does-not-fit',
        message: `"${other}" is an item of poe1, this build is of poe2.`,
      },
    });
    expect(await items.find('L0123456789', build)).toMatchObject({
      error: { code: 'unknown-handle' },
    });
  });
});
