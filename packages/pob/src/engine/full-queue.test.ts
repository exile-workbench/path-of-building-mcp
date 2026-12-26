// @layer unit. S40 R3: how many requests of one game may wait, on a fake clock and fake processes.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { got, lost, rig, WAITS } from './fake-process.testkit.ts';

describe('a full queue', () => {
  it('answers busy to the 17th waiting request of one game, and takes one again when a place is free', async () => {
    const t = rig();
    const caller = new AbortController();
    const running = t.ask('running');
    const waiting = Array.from({ length: 15 }, (_, n) => t.ask(`waiting ${String(n)}`));
    const leaving = t.ask('leaving', { signal: caller.signal });
    const over = t.ask('over');
    const otherGame = t.ask('other game', { game: 'poe1' });
    await flush();

    expect(over()).toEqual(lost('busy', { says: '16 requests' }));
    expect([running(), leaving(), otherGame(), ...waiting.map((look) => look())]).toEqual(
      Array.from({ length: 18 }, () => WAITS),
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
