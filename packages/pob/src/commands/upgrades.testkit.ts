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

const ringWorld = (): World => ({
  ...twoSetsWorld({
    items: [worn('Ring 1', { text: 'Rarity: RARE\nOld Ring\nGold Ring', lines: [LIFE] })],
  }),
  moved: better,
  named: () => ({ rows: [], note: null }),
});

export const marketCommands = (more: Pick<BenchFields, 'before'> = {}): Bench => {
  const t = bench({ world: ringWorld(), ...more });
  const { search, itemFilters } = t.market.market;
  search.standing(thirtyEach);
  itemFilters.standing(() => ({ ok: true, stats: [], unmapped: [] }));
  return t;
};
