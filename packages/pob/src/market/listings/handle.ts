// The id of a fetched listing (S42 R27): its listing id and its item, so a new price keeps it and a changed item gets another.
import { createHash } from 'node:crypto';
import type { ListingId } from '@exile-workbench/contracts';
import { ordinal } from '../../builds/build-id.ts';
import type { ListingHandle } from '../types.ts';

const HANDLE = /^L[0-9a-f]{10}$/u;

export const isHandle = (text: string): text is ListingHandle => HANDLE.test(text);

/** Members of a fetched item that tell of the offer: the seller's price note, and whether the site saw it just now. */
const OF_THE_OFFER: readonly string[] = ['note', 'forum_note', 'verified'] as const;

/** Members in one order: their order is no part of the item. */
const sorted = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !(value instanceof Array)
    ? Object.fromEntries(
        Object.entries<unknown>({ ...value }).toSorted(([a], [b]) => ordinal(a, b)),
      )
    : value;

export const handleOf = (
  listingId: ListingId,
  item: Readonly<Record<string, unknown>>,
): ListingHandle => {
  const own = Object.fromEntries(
    Object.entries(item).filter(([member]) => !OF_THE_OFFER.includes(member)),
  );
  const text = JSON.stringify([listingId, own], sorted);
  return `L${createHash('sha256').update(text).digest('hex').slice(0, 10)}`;
};
