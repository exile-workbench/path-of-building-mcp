// @layer unit. A fetched listing as a candidate: one that goes into the slot, one that does not, one that is not read.
import { ListingIdSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { foundCandidate } from './found-candidate.ts';
import type { ReadItem } from './slot-looks.ts';

const candidate = async (item: ReadItem) =>
  foundCandidate({ id: ListingIdSchema.parse('a1') }, 'Ring 1', async () => Promise.resolve(item));

describe('a found listing', () => {
  it('that fits is put into the slot as it reads, with nothing moved over', async () => {
    expect(await candidate({ text: 'Gold Ring', fits: true })).toEqual({
      ...{ name: 'a1', marks: [] },
      changes: [{ kind: 'item', slot: 'Ring 1', text: 'Gold Ring', carry: [] }],
    });
  });

  it('that does not fit is refused by the name of the slot', async () => {
    const message = 'Path of Building does not let this item into Ring 1';

    expect(await candidate({ text: 'Vaal Gloves', fits: false })).toEqual({
      name: 'a1',
      refused: { code: 'does-not-fit', message },
    });
  });

  it('that is not read keeps the reason', async () => {
    const refused = { code: 'bad-arguments', message: 'no base' } as const;

    expect(await candidate({ refused })).toEqual({ name: 'a1', refused });
  });
});
