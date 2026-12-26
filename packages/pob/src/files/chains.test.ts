// @layer unit. S43 R11a: one chain per key, gone when it is empty.
import { describe, expect, it } from 'vitest';
import { createChains } from './chains.ts';

const turn = async (): Promise<void> => {
  await Promise.resolve();
};

describe('the chains', () => {
  it('run the works of one key one after another and do not hold another key', async () => {
    const chains = createChains();
    const seen: string[] = [];
    const work = (name: string) => async (): Promise<string> => {
      seen.push(`${name} begins`);
      await turn();
      seen.push(`${name} ends`);
      return name;
    };
    const runs = [
      chains.inTurn('a', work('one')),
      chains.inTurn('a', work('two')),
      chains.inTurn('b', work('other')),
    ];
    expect(chains.size()).toBe(2);
    expect(await Promise.all(runs)).toEqual(['one', 'two', 'other']);
    const ofA = seen.filter((line) => !line.startsWith('other'));
    expect(ofA).toEqual(['one begins', 'one ends', 'two begins', 'two ends']);
    expect(seen.indexOf('other begins')).toBeLessThan(seen.indexOf('two begins'));
  });

  it('hand a failure to its own caller, go on, and hold nothing when empty', async () => {
    const chains = createChains();
    const failed = chains.inTurn('a', async () => {
      await turn();
      throw new Error('planted');
    });
    const next = chains.inTurn('a', async () => Promise.resolve('next'));
    await expect(failed).rejects.toThrow('planted');
    expect(await next).toBe('next');
    expect(chains.size()).toBe(0);
  });
});
