// @layer unit. S42 R20, R21, AC54: `upgrades` and `price` as held runs: what a call past its wait answers, the rest by the run's id, an equal call that joins, and the end after 900 s.
import { describe, expect, it } from 'vitest';
import { marketCommands } from '../commands/upgrades.testkit.ts';
import { refusal } from './market.testkit.ts';

const runIn = (text: string): string => /`run_id` (r\d+)/u.exec(text)?.[1] ?? 'no run';

describe('a run past its wait', () => {
  it('answers what is ready, is read by its id and joined by an equal call', async () => {
    const t = marketCommands();
    const { search } = t.market.market;
    const held = search.hold();
    const args = { build_id: await t.load(), slot: 'Ring 1' };

    const first = t.text('upgrades', { ...args, wait_s: 5 });
    await expect.poll(held.waiting).toBe(1);
    held.letGo();
    await expect.poll(held.waiting).toBe(1);
    await t.advance(5000);
    const early = await first;

    expect(early).toMatch(/Ring 1: the best measured listing is /u);
    expect(early).toMatch(/NOT FINISHED. It stands at: searching Ring 1\./u);
    expect(runIn(early)).toBe('r1');

    const searches = search.asked().length;
    const joined = await t.text('upgrades', { ...args, wait_s: 0 });
    expect(runIn(joined)).toBe('r1');
    expect(search.asked()).toHaveLength(searches);

    held.open();
    const rest = await t.text('run', { run_id: 'r1' });
    expect(rest).toMatch(/Ring 1: the best measured listing is .*handle L/u);
    expect(rest).not.toContain('NOT FINISHED');
  });

  it('a price of a whole build answers the items that are done', async () => {
    const t = marketCommands();
    const held = t.market.market.price.hold();
    const args = { build_id: await t.load(), all: true };

    const first = t.text('price', { ...args, wait_s: 5 });
    await expect.poll(held.waiting).toBe(1);
    await t.advance(5000);
    const early = await first;
    expect(early).toMatch(
      /^Price of the build, .*\nNOT FINISHED. It stands at: searching item 1 of 1/u,
    );
    expect(early).toContain('not reached, the run is not there yet');

    expect(runIn(await t.text('price', { ...args, wait_s: 0 }))).toBe('r1');
    held.open();
    const rest = await t.text('run', { run_id: 'r1' });
    expect(rest).not.toContain('NOT FINISHED');
    expect(rest).toContain('source: trade');
    expect(t.market.market.calls().price).toBe(1);
  });

  it('says how long the bank still makes it wait', async () => {
    const t = marketCommands();
    t.market.market.search.next(refusal('bank', { retryAfterS: 40 }));
    const args = { build_id: await t.load(), slot: 'Ring 1', wait_s: 10 };

    const call = t.text('upgrades', args);
    await expect.poll(() => t.market.market.calls().search).toBe(1);
    await t.advance(10_000);
    expect(await call).toContain('searching Ring 1, waiting for the trade bank, 30 s left');
  });

  it('ends 900 s after its start with what was ready, and withdraws what waits', async () => {
    const t = marketCommands();
    const held = t.market.market.search.hold();
    const call = t.text('upgrades', { build_id: await t.load(), slot: 'Ring 1', wait_s: 0 });
    await call;
    await expect.poll(held.waiting).toBe(1);
    held.letGo();
    await expect.poll(held.waiting).toBe(1);
    await t.advance(900_000);

    const text = await t.text('run', { run_id: 'r1' });
    expect(text).toContain('Cut short, ');
    expect(text).toMatch(/Ring 1: the best measured listing is /u);
    expect(held.waiting()).toBe(0);
  });
});
