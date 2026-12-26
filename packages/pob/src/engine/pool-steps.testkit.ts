// The events a random run of the pool is made of, and the plan of one seed. Test code only.
import type { Game } from '@exile-workbench/contracts';
import fc from 'fast-check';
import { DEADLINE_MS, EXIT_WAIT_MS, IDLE_MS } from './fake-process.testkit.ts';

export const GAMES = ['poe1', 'poe2'] as const;
const RUN_IDS = [null, 'r1', 'r2', 'r3'] as const;
const FAULTS = [
  'exit',
  'refuse',
  'stray',
  'wrong proof',
  'fat',
  'exit if killed',
  'exit if killed',
] as const;
export type Fault = (typeof FAULTS)[number];

/** One event. `pick` chooses among the processes or callers there are. */
export type Step =
  | {
      readonly do: 'ask';
      readonly game: Game;
      readonly runId: string | null;
      readonly count: number;
      /** How many answers the caller refuses before it takes one. */
      readonly refuses: number;
    }
  | { readonly do: 'serve'; readonly pick: number }
  | { readonly do: 'fault'; readonly fault: Fault; readonly pick: number }
  | { readonly do: 'abort'; readonly pick: number }
  | { readonly do: 'cancel'; readonly runId: string }
  | { readonly do: 'advance'; readonly ms: number }
  | {
      readonly do: 'machine';
      readonly game: boolean | null;
      readonly freeGb: number;
      readonly max: number | 'auto';
      /** The next start throws. */
      readonly noStart: boolean;
    };

const stepArbitrary = (): fc.Arbitrary<Step> =>
  fc.oneof(
    {
      weight: 6,
      arbitrary: fc.record({
        do: fc.constant('ask' as const),
        game: fc.constantFrom(...GAMES),
        runId: fc.constantFrom(...RUN_IDS),
        count: fc.constantFrom(1, 1, 3, 12, 25),
        refuses: fc.constantFrom(0, 0, 0, 0, 1, 2),
      }),
    },
    {
      weight: 16,
      arbitrary: fc.record({ do: fc.constant('serve' as const), pick: fc.nat(5) }),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        do: fc.constant('fault' as const),
        fault: fc.constantFrom(...FAULTS),
        pick: fc.nat(5),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ do: fc.constant('abort' as const), pick: fc.nat(40) }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        do: fc.constant('cancel' as const),
        runId: fc.constantFrom('r1', 'r2', 'r3'),
      }),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        do: fc.constant('advance' as const),
        ms: fc.constantFrom(1000, EXIT_WAIT_MS, DEADLINE_MS - 1000, DEADLINE_MS, IDLE_MS),
      }),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        do: fc.constant('machine' as const),
        game: fc.constantFrom(false, false, true, null),
        freeGb: fc.constantFrom(32, 32, 32, 9, 5, 0),
        max: fc.constantFrom('auto' as const, 'auto' as const, 1, 3),
        noStart: fc.constantFrom(false, false, false, true),
      }),
    },
  );
type Plan = { readonly steps: readonly Step[]; readonly stopAt: number };

const planArbitrary = (): fc.Arbitrary<Plan> =>
  fc.record({
    steps: fc.array(stepArbitrary(), { minLength: 30, maxLength: 120, size: 'max' }),
    // Where the stop falls. Past the end = after everybody was served.
    stopAt: fc.nat(240),
  });

/** The plan of one seed, the same in every run. */
export const planOf = (seed: number): Plan => {
  const [plan] = fc.sample(planArbitrary(), { seed, numRuns: 1 });
  if (plan === undefined) {
    throw new Error(`no plan of the seed ${String(seed)}`);
  }
  return plan;
};
