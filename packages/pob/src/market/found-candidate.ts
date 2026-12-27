// A fetched listing as a candidate to be measured in its slot, or as one that is refused before.
import type { Candidate } from '../measure/measure.ts';
import type { ReadItem } from './slot-looks.ts';
import type { FoundListing } from './types.ts';

/** Its name is the listing's id. */
export const foundCandidate = async (
  { id: name }: Pick<FoundListing, 'id'>,
  slot: string,
  read: () => Promise<ReadItem>,
): Promise<Candidate> => {
  const item = await read();
  if ('refused' in item) {
    return { name, refused: item.refused };
  }
  return item.fits
    ? { name, changes: [{ kind: 'item', slot, text: item.text, carry: [] }], marks: [] }
    : {
        name,
        refused: {
          code: 'does-not-fit',
          message: `Path of Building does not let this item into ${slot}`,
        },
      };
};
