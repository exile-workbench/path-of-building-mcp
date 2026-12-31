// @layer unit. The command `outfit`: its arguments, its answer through a held run.
import { describe, expect, it } from 'vitest';
import { page } from '../market/slot.testkit.ts';
import type { Bench } from './commands.testkit.ts';
import { marketCommands, stateCounts } from './upgrades.testkit.ts';

const ARGS = { slots: ['Ring 1'], budget: 3 } as const;

/** Every search finds three items, the first of them the good one. */
const fewCommands = (): Bench => {
  const t = marketCommands();
  t.market.market.search.standing(() => page('few', { total: 3 }));
  return t;
};

describe('outfit', () => {
  it('names the best set with its handles, and says what its numbers stand on', async () => {
    const t = fewCommands();
    const text = await t.text('outfit', { build_id: await t.load(), ...ARGS });

    expect(text).toMatch(
      /^The best set measured for at most 3 divine: 1 item for 1 divine, \+50%/u,
    );
    expect(text).toMatch(/Ring 1: .*; handle L[0-9a-f]{10}; /u);
    expect(text).toContain('What these numbers stand on:');
  });

  it('measures a set in the other states that are asked for, and refuses one that cannot be made', async () => {
    const t = fewCommands();
    const id = await t.load();
    const text = async (option: string) =>
      t.text('outfit', {
        ...{ build_id: id, ...ARGS },
        also_in: [[{ kind: 'config', option, value: true }], [{ kind: 'empty', slot: 'Amulet' }]],
      });

    expect(await text('conditionEnemyShocked')).toContain(
      'Every set answered was measured in these states too: conditionEnemyShocked = true; Amulet empty',
    );
    expect(stateCounts(t, 'conditionEnemyShocked')).toEqual(new Set([1]));
    expect(await t.text('outfit', { build_id: id, ...ARGS, also_in: [] })).toMatch(
      /^The best set /u,
    );
    const searches = t.market.market.calls().search;
    expect(await text('conditionEnemyShoked')).toMatch(/^[a-z-]+: .*conditionEnemyShoked/u);
    expect(t.market.market.calls().search).toBe(searches);
  });

  it('answers what is ready past its wait, and `run` the rest', async () => {
    const t = fewCommands();
    const held = t.market.market.search.hold();
    const first = t.text('outfit', { build_id: await t.load(), ...ARGS, wait_s: 5 });
    await expect.poll(held.waiting, { interval: 1 }).toBe(1);
    held.letGo();
    await expect.poll(held.waiting, { interval: 1 }).toBe(1);
    await t.advance(5000);
    const early = await first;

    expect(early).toMatch(/^The best set measured for .*\nNOT FINISHED\. It stands at: searching/u);
    held.open();
    const rest = await t.text('run', { run_id: 'r1' });
    expect(rest).toMatch(/^The best set measured for /u);
    expect(rest).not.toContain('NOT FINISHED');
  });

  it('needs a budget', async () => {
    const t = fewCommands();
    const id = await t.load();

    expect(await t.text('outfit', { build_id: id })).toMatch(/^bad-arguments: .*budget/u);
  });
});
