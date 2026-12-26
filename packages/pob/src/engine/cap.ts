// How many engines may run at once (S41 R29): the smallest of the limits, read off the machine anew at each call. Every number of the pool's size stands here.

const GB = 1024 ** 3;

/** None of them is benched: they come from single observations (S41 "constraints"). */
export const POOL_LIMITS: {
  readonly engineBytes: number;
  readonly reserveBytes: Readonly<Record<'closed' | 'running', number>>;
  readonly share: Readonly<Record<'closed' | 'running', number>>;
  readonly waitingPerEngine: number;
  readonly requestsPerTurn: number;
  readonly extraIdleMs: number;
} = {
  /** An engine above it is ended after its request, and each one gets this much of the free memory (R4, R29). */
  engineBytes: 1.5 * GB,
  reserveBytes: { closed: 4 * GB, running: 8 * GB },
  /** Of the logical processors (D-S41-7). */
  share: { closed: 3 / 8, running: 1 / 8 },
  /** Another engine starts only when more requests than this wait per engine of the game (R31). */
  waitingPerEngine: 10,
  /** A game whose runs have more waiting gives its seat to the other one only after so many, as a start costs some ten rows (R32). */
  requestsPerTurn: 10,
  /** The idle end of an engine that is not the last one of its game (R31). */
  extraIdleMs: 60_000,
} as const;

/** What the pool reads of the PC and its settings. */
export type Machine = {
  readonly logicalProcessors: number;
  readonly freeBytes: () => number;
  /** Null = not known, which counts as running (D12). */
  readonly gameRunning: () => boolean | null;
  /** Answers how to stop listening. */
  readonly onGameChange: (fn: () => void) => () => void;
  /** The setting `pob.maxEngines`. */
  readonly maxEngines: () => number | 'auto';
};

export type PoolCap = {
  readonly engines: number;
  /** The limit that gave the smallest number (R34). */
  readonly setBy: 'processors' | 'memory' | 'game' | 'setting';
};

type Limit = { readonly setBy: PoolCap['setBy']; readonly engines: number };

/**
 * `living` holds the memory of each living engine, which counts as free. Null = not known before its first answer: it
 * counts as what one engine may take, so a start never lowers the cap that allowed it.
 */
export const capOf = (machine: Machine, living: readonly (number | null)[]): PoolCap => {
  const { share, reserveBytes, engineBytes } = POOL_LIMITS;
  const free = living.reduce<number>(
    (sum, bytes) => sum + (bytes ?? engineBytes),
    machine.freeBytes(),
  );
  const byMemory = (reserve: number): number => Math.floor((free - reserve) / engineBytes);
  const byProcessors = (part: number): number => Math.floor(machine.logicalProcessors * part);
  const max = machine.maxEngines();
  const setting: Limit = { setBy: 'setting', engines: max === 'auto' ? Infinity : max };
  // In the order of a tie (R34). The smaller share and the bigger reserve of a running game are one limit.
  const limits: readonly Limit[] =
    machine.gameRunning() === false
      ? [
          { setBy: 'memory', engines: byMemory(reserveBytes.closed) },
          { setBy: 'processors', engines: byProcessors(share.closed) },
          setting,
        ]
      : [
          {
            setBy: 'game',
            engines: Math.min(byMemory(reserveBytes.running), byProcessors(share.running)),
          },
          setting,
        ];
  const least = limits.reduce((a, b) => (b.engines < a.engines ? b : a));
  return { engines: Math.max(1, least.engines), setBy: least.setBy };
};
