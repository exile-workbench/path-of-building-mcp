// @layer unit. S41 R29, R34, AC33: how many engines may run, and which limit says so.
import { describe, expect, it } from 'vitest';
import { capOf, type Machine } from './cap.ts';

const GB = 1024 ** 3;

type Given = {
  readonly processors?: number;
  readonly freeGb?: number;
  readonly game?: 'closed' | 'running' | 'unknown';
  readonly max?: number | 'auto';
  readonly living?: readonly (number | null)[];
};

const cap = ({
  processors = 16,
  freeGb = 32,
  game = 'closed',
  max = 'auto',
  living = [],
}: Given) => {
  const machine: Machine = {
    logicalProcessors: processors,
    freeBytes: () => freeGb * GB,
    gameRunning: () => (game === 'unknown' ? null : game === 'running'),
    onGameChange: () => () => undefined,
    maxEngines: () => max,
  };
  return capOf(machine, living);
};

describe('the cap', () => {
  it('is 6 closed, 2 running or unknown, 1 on four processors', () => {
    expect(cap({ game: 'closed' })).toEqual({ engines: 6, setBy: 'processors' });
    expect(cap({ game: 'running' })).toEqual({ engines: 2, setBy: 'game' });
    expect(cap({ game: 'unknown' })).toEqual({ engines: 2, setBy: 'game' });
    expect(cap({ processors: 4, game: 'closed' }).engines).toBe(1);
    expect(cap({ processors: 4, game: 'running' }).engines).toBe(1);
  });

  it.each([
    // 4 GB stay free with the game closed, 8 GB while it runs, and an engine takes 1.5 GB.
    [{ freeGb: 8.5 }, { engines: 3, setBy: 'memory' }],
    [{ freeGb: 8.4 }, { engines: 2, setBy: 'memory' }],
    [{ freeGb: 2 }, { engines: 1, setBy: 'memory' }],
    [
      { freeGb: 9.5, game: 'running' },
      { engines: 1, setBy: 'game' },
    ],
    [
      { freeGb: 1, game: 'running' },
      { engines: 1, setBy: 'game' },
    ],
    [{ max: 3 }, { engines: 3, setBy: 'setting' }],
    [{ max: 16 }, { engines: 6, setBy: 'processors' }],
    [
      { max: 1, game: 'running' },
      { engines: 1, setBy: 'setting' },
    ],
  ] as const)('%o gives %o', (given, want) => {
    expect(cap(given)).toEqual(want);
  });

  it('a tie goes to the game, then the memory, then the processors, then the setting', () => {
    expect(cap({ game: 'running', max: 2 })).toEqual({ engines: 2, setBy: 'game' });
    expect(cap({ freeGb: 13, max: 6 })).toEqual({ engines: 6, setBy: 'memory' });
    expect(cap({ max: 6 })).toEqual({ engines: 6, setBy: 'processors' });
  });

  it('counts the memory of living engines as free, so a start does not lower it', () => {
    expect(cap({ freeGb: 7 })).toEqual({ engines: 2, setBy: 'memory' });
    expect(cap({ freeGb: 6, living: [0.5 * GB, 0.5 * GB] }).engines).toBe(2);
    expect(cap({ freeGb: 6, living: [0.5 * GB, null] }).engines).toBe(2);
    expect(cap({ freeGb: 6 }).engines).toBe(1);
  });
});
