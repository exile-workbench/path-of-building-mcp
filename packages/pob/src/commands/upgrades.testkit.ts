// A bench with a worn ring and a trade site that answers each slot, for the commands of the market. Test code only.
import type { BuildFacts } from '../engine/protocol.ts';
import { thirtyEach, worn } from '../market/upgrades.testkit.ts';
import {
  bench,
  twoSetsWorld,
  type Bench,
  type BenchFields,
  type World,
} from './commands.testkit.ts';

const LIFE = {
  ...{ text: '+30 to maximum Life', section: 'explicit', understood: true, marks: [] },
} as const;

/** The first listing of each search is worth half the damage more, every other item nothing. */
const better = ({ items }: BuildFacts): Readonly<Record<string, number>> => ({
  CombinedDPS: items.some(({ name }) => name.endsWith('x0')) ? 1500 : 1000,
});

const ringWorld = ({ moved, told }: Pick<World, 'moved' | 'told'>): World => ({
  ...twoSetsWorld({
    items: [worn('Ring 1', { text: 'Rarity: RARE\nOld Ring\nGold Ring', lines: [LIFE] })],
  }),
  moved,
  ...(told === undefined ? {} : { told }),
  named: () => ({ rows: [], note: null }),
});

/** Of each item tried where the option is set, how many of its changes were told to the engine as the state. */
export const stateCounts = ({ requests }: Bench, option: string): ReadonlySet<number | undefined> =>
  new Set(
    requests.flatMap((each) =>
      each.op === 'try' &&
      each.changes.some((change) => change.kind === 'config' && change.option === option) &&
      each.changes.some(({ kind }) => kind === 'item')
        ? [each.stateChanges]
        : [],
    ),
  );

/** `moved` = what the items are worth, in place of that. */
export const marketCommands = ({
  moved = better,
  told,
  ...more
}: Pick<BenchFields, 'before'> & Partial<Pick<World, 'moved' | 'told'>> = {}): Bench => {
  const t = bench({
    world: ringWorld({ moved, ...(told === undefined ? {} : { told }) }),
    ...more,
  });
  const { search, itemFilters } = t.market.market;
  search.standing(thirtyEach);
  itemFilters.standing(() => ({ ok: true, stats: [], unmapped: [] }));
  return t;
};
