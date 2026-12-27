// @layer unit. What Path of Building's commands are without Exile Workbench: the ones listed, what `load` says it takes, and the refusal of each way that needs a site.
import { POB_COMMANDS } from '@exile-workbench/pob';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aloneCommands, NO_DOORS, NO_MARKET } from './alone.ts';

const signal = new AbortController().signal;

describe('the commands of the server alone', () => {
  it('are all but the six that ask a site for characters or prices, in the same order', () => {
    const needSite = ['upgrades', 'search', 'outfit', 'listing', 'price', 'characters'];

    expect(aloneCommands().map(({ name }) => name)).toEqual(
      POB_COMMANDS.map(({ name }) => name).filter((name) => !needSite.includes(name)),
    );
    expect(aloneCommands()).toHaveLength(18);
  });

  it('show `load` with the ways that work here, and what to do with a link or a character', () => {
    const load = aloneCommands().find(({ name }) => name === 'load');

    const shown = z.record(z.string(), z.unknown()).parse(load?.args['properties']);

    expect(Object.keys(shown)).toEqual([
      'file',
      'code',
      'xml',
      'character_json',
      'game',
      'stage',
      'wait_s',
    ]);
    expect(load?.purpose).toMatch(/^Reads a Path of Exile 1 or 2 build and holds it/u);
    expect(load?.purpose).toMatch(/This server asks no site/u);
    expect(load?.purpose).toMatch(/It returns what the build is, what the load left out/u);
    expect(JSON.stringify(load)).not.toMatch(/ladder|daemon|`characters`/u);
  });

  it('leave every other command as it is', () => {
    const others = aloneCommands().filter(({ name }) => name !== 'load');

    expect(others.every((command) => POB_COMMANDS.includes(command))).toBe(true);
  });
});

describe('a way that needs a site', () => {
  it('of a link says to copy the export code', async () => {
    const refusal = await NO_DOORS.buildSite({ link: 'https://pobb.in/abc' }, signal);

    expect(refusal).toMatchObject({ ok: false, code: 'off' });
    expect(refusal.ok ? '' : refusal.message).toMatch(/export code.*`code`/u);
  });

  it('of a character says to import it in Path of Building', async () => {
    const asks = [
      NO_DOORS.character({ game: 'poe2', name: 'A' }, signal),
      NO_DOORS.characters({ game: 'poe2' }, signal),
    ];

    for (const refusal of await Promise.all(asks)) {
      expect(refusal).toMatchObject({ ok: false, code: 'off' });
      expect(refusal.ok || !('message' in refusal) ? '' : refusal.message).toMatch(
        /import.*`file`/u,
      );
    }
  });

  it('of a price was never asked and never will be', async () => {
    expect(await NO_MARKET.names({ game: 'poe1' }, signal)).toEqual({
      ok: false,
      kind: 'part-off',
      retryAfterS: null,
      text: 'this server asks for no prices, Exile Workbench does',
      spend: { searches: 0, fetches: 0 },
    });
  });
});
