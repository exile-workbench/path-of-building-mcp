// @layer unit. What `upgrades` and `outfit` share: a market that let no search through is a refusal, and an answer carries its run and what its numbers stand on.
import { describe, expect, it } from 'vitest';
import { refusal } from '../market/market.testkit.ts';
import { marketCommands } from './upgrades.testkit.ts';

const COMMANDS = [
  ['upgrades', { slot: 'Ring 1' }],
  ['search', { slot: 'Ring 1', query: { type: 'Gold Ring' } }],
  ['outfit', { slots: ['Ring 1'], budget: 3 }],
] as const;

describe('a command of the market', () => {
  it.each(COMMANDS)('%s refuses when the market let no search through', async (name, args) => {
    const t = marketCommands();
    t.market.market.search.standing(() => refusal('bank', { retryAfterS: 120 }));

    expect(await t.text(name, { build_id: await t.load(), ...args })).toBe(
      'market-refused: Nothing was searched: the bank says wait 120 seconds.\nhint: ask again in 120 s',
    );
  });

  it.each(COMMANDS)('%s says what its numbers stand on', async (name, args) => {
    const t = marketCommands();

    expect(await t.text(name, { build_id: await t.load(), ...args })).toContain(
      '\nWhat these numbers stand on:\n',
    );
  });
});
