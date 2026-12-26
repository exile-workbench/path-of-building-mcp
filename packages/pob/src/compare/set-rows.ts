// The sets two builds do not share, in a line or two (S43 R34): a guide has a tree, an item, a skill and a config set for each of its stages, and each of them by itself is a row of the data.
import { plainText } from '../answers/value.ts';
import type { Difference } from '../same/difference.ts';
import { SQUIRE_PLACE } from '../same/sets.ts';

const distinct = (texts: readonly string[]): readonly string[] => [...new Set(texts)];

/** Whether a difference is about a set as a whole, so that `setRows` tells it. */
export const isOfSets = ({ part }: Difference): boolean => part === 'set' || part === 'active-set';

// PoB names a set without a title so.
const titleOf = (title: string | null): string =>
  plainText(title ?? '').trim() === '' ? 'Default' : plainText(title ?? '').trim();

const isOneTitle = ({ mine, theirs }: Difference): boolean =>
  titleOf(mine).toLowerCase() === titleOf(theirs).toLowerCase();

// The id behind the title is another one in each kind of set.
const inUse = (set: string | null): string => titleOf(set).replace(/ \(\d+\)$/u, '');

// The Squire's set is his gear, no stage (S40 R16a).
const squireRows = (named: readonly Difference[]): readonly string[] =>
  named.map((each) => {
    const { what, mine, theirs } = each;
    if (what === 'title') {
      return `The title of the Squire's item set: yours ${titleOf(mine)}, theirs ${titleOf(theirs)}`;
    }
    return `The Squire's own item set: only ${mine === null ? 'theirs' : 'yours'} has one, ${titleOf(mine ?? theirs)}`;
  });

export const setRows = (all: readonly Difference[]): readonly string[] => {
  const isSquires = ({ part, place }: Difference): boolean =>
    part === 'set' && place === SQUIRE_PLACE;
  const named = all.filter((each) => !isSquires(each));
  const whole = named.filter(({ part, what }) => part === 'set' && what === 'set');
  const onlyIn = (has: 'mine' | 'theirs', lacks: 'mine' | 'theirs'): readonly string[] =>
    distinct(whole.filter((each) => each[lacks] === null).map((each) => titleOf(each[has])));
  const [theirs, mine] = [onlyIn('theirs', 'mine'), onlyIn('mine', 'theirs')];
  const titles = named
    .filter((each) => each.part === 'set' && each.what === 'title' && !isOneTitle(each))
    .map(
      (each) => `The title of a set: yours ${titleOf(each.mine)}, theirs ${titleOf(each.theirs)}`,
    );
  const used = named
    .filter(({ part }) => part === 'active-set')
    .map((each) => `The stage in use: yours ${inUse(each.mine)}, theirs ${inUse(each.theirs)}`);
  return [
    ...(theirs.length === 0 ? [] : [`Stages only theirs has: ${theirs.join(', ')}`]),
    ...(mine.length === 0 ? [] : [`Stages only yours has: ${mine.join(', ')}`]),
    ...distinct(titles),
    // Where one has stages the other has not, the basis of each column says which is in use.
    ...(whole.length === 0 ? distinct(used) : []),
    ...squireRows(all.filter(isSquires)),
  ];
};
