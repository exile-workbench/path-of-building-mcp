// @layer unit. How many requests of one game may wait, on a fake clock and fake processes.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import type { WaitingRoom } from './ask.ts';
import { got, lost, rig, WAITS } from './fake-process.testkit.ts';
import { poolRig } from './pool.testkit.ts';

const MIB = 1024 * 1024;

describe('a full queue', () => {
  it('answers busy to the 501st waiting request of one game, and takes one again when a place is free', async () => {
    const t = rig();
    const caller = new AbortController();
    const running = t.ask('running');
    const waiting = Array.from({ length: 499 }, (_, n) => t.ask(`waiting ${String(n)}`));
    const leaving = t.ask('leaving', { signal: caller.signal });
    const over = t.ask('over');
    const otherGame = t.ask('other game', { game: 'poe1' });
    await flush();

    expect(over()).toEqual(lost('busy', { says: '500 requests' }));
    expect([running(), leaving(), otherGame(), ...waiting.map((look) => look())]).toEqual(
      Array.from({ length: 502 }, () => WAITS),
    );

    caller.abort();
    const inItsPlace = t.ask('in its place');
    const overAgain = t.ask('over again');
    await flush();
    expect([inItsPlace(), overAgain()]).toEqual([WAITS, lost('busy')]);

    await t.nth(1).serve('running');
    const afterAnAnswer = t.ask('after an answer');
    await flush();
    expect([running(), afterAnAnswer()]).toEqual([got('running'), WAITS]);
    expect(t.nth(1).xmls()).not.toContain('over');
    expect(t.started()).toHaveLength(2);
  });
});

describe('the line of the pool', () => {
  it('forty single requests at once wait their turn, before the rows of a run, and all are answered', async () => {
    const t = poolRig();
    t.world.max = 1;
    const rows = t.list('r', 40);
    const names = Array.from({ length: 40 }, (_, i) => `single ${String(i)}`);
    const singles = names.map((name) => t.ask(name));
    await flush();
    expect(singles.map((look) => look())).toEqual(names.map(() => WAITS));
    await t.drain();
    expect(singles.map((look) => look())).toEqual(names.map(got));
    expect(t.rows(1)).toEqual([...names, ...t.names('r', 40)]);
    expect(rows.map((row) => row())).toEqual(t.names('r', 40).map(got));
  });

  it('a full room is busy by the number or by the bytes, for single requests of that game alone', async () => {
    const full = async (room: WaitingRoom, big: string) => {
      const t = poolRig(room);
      t.world.max = 1;
      const rows = t.list('r', 40);
      // The first one takes the starting engine from a row, two wait.
      const singles = ['at work', `one ${big}`, `two ${big}`, `three ${big}`].map((name) =>
        t.ask(name),
      );
      const other = t.ask('other', { game: 'poe1' });
      await flush();
      expect([other(), ...rows.map((row) => row())]).toEqual(
        Array.from({ length: 41 }, () => WAITS),
      );
      return singles.map((look) => look());
    };
    const busy = (says: string) => [WAITS, WAITS, WAITS, lost('busy', { says })];

    expect(await full({ requests: 2, bytes: Infinity }, '')).toEqual(busy('2 requests of 1 MB'));
    expect(await full({ requests: 500, bytes: 2.5 * MIB }, 'x'.repeat(MIB))).toEqual(
      busy('2 requests of 3 MB'),
    );
    // One that is bigger than the room itself waits alone.
    expect((await full({ requests: 500, bytes: 10 }, ''))[1]).toEqual(WAITS);
  });
});
