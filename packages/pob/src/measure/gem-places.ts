// Where a gem stands in another state of the build: a change names it by its place in the build as it is given, and a state that takes a gem out moves the later ones.
import type { Change } from '../engine/protocol.ts';

/** The gems of a group in their order, by who they are: each has a mark of its own. */
type Gems = readonly symbol[];

const after = (gems: Gems, change: Change, mark: symbol): Gems => {
  if (change.kind !== 'gem') {
    return gems;
  }
  switch (change.act) {
    case 'add':
      return [...gems, mark];
    case 'remove':
      return gems.toSpliced(change.place - 1, 1);
    case 'replace':
      return gems.with(change.place - 1, mark);
    case 'set':
      return gems;
  }
};

const groupOf = (change: Change): number | null =>
  'group' in change && change.group !== 'all' ? change.group : null;

const placeOf = (change: Change): number | null => {
  if (change.kind === 'skill-choices') {
    return change.gem?.place ?? null;
  }
  return change.kind === 'gem' && change.act !== 'add' ? change.place : null;
};

const placedAt = (change: Change, place: number): Change => {
  if (change.kind === 'skill-choices' && change.gem !== undefined) {
    return { ...change, gem: { ...change.gem, place } };
  }
  return change.kind === 'gem' && change.act !== 'add' ? { ...change, place } : change;
};

type Lists = { readonly here: Gems; readonly there: Gems };

/** `changes` with the places their gems have in the state. Null = one of the gems is not there. `counts` = the gems of each group of the build as it is given. */
export const gemsPlacedIn = (
  {
    counts,
    state,
  }: { readonly counts: ReadonlyMap<number, number>; readonly state: readonly Change[] },
  changes: readonly Change[],
): readonly Change[] | null => {
  const lists = new Map<number, Lists>();
  const startOf = (group: number, count: number): Lists => {
    const here = Array.from({ length: count }, () => Symbol('gem'));
    const own = state.filter((each) => groupOf(each) === group);
    return {
      here,
      there: own.reduce<Gems>((gems, each) => after(gems, each, Symbol('gem')), here),
    };
  };
  const placed: Change[] = [];
  for (const change of changes) {
    const group = groupOf(change);
    const count = group === null ? undefined : counts.get(group);
    if (group === null || count === undefined) {
      placed.push(change);
      continue;
    }
    const { here, there } = lists.get(group) ?? startOf(group, count);
    const place = placeOf(change);
    const at = place === null ? null : there.findIndex((mark) => mark === here[place - 1]);
    if (at === -1) {
      return null;
    }
    const moved = at === null ? change : placedAt(change, at + 1);
    const mark = Symbol('gem');
    lists.set(group, { here: after(here, change, mark), there: after(there, moved, mark) });
    placed.push(moved);
  }
  return placed;
};
