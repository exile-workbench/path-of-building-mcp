// @layer unit
// A ladder character as a source over the recorded answers of the builds door.
import { AgentBuildsAnswerSchema } from '@exile-workbench/contracts';
import type { AgentBuildsAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { nobodyLeaves, fakeDoors, recorded, refusalText } from '../doors/doors.testkit.ts';
import { fromLadder } from './ladder.ts';

const FILE = 'agent-builds.json';
const PLAYER = 'Account1#0001/Character3';

const one = () => recorded(FILE, 'accountResponse', AgentBuildsAnswerSchema);
const nothing = () => recorded(FILE, 'emptyResponse', AgentBuildsAnswerSchema);

/** Another player's row, with no code as the door gives it when none is asked. */
const another = (): AgentBuildsAnswer => recorded(FILE, 'pageResponse', AgentBuildsAnswerSchema);

const ask = async (doors: ReturnType<typeof fakeDoors>, ladder = PLAYER) =>
  fromLadder({ ladder, game: 'poe2' }, doors.port, nobodyLeaves());

describe('a ladder character', () => {
  it('is the newest row with its date, an ended archive says so', async () => {
    const [row] = one().rows;
    if (row === undefined) {
      throw new Error('the recorded answer has no row');
    }
    const older = { ...row, asOf: '2026-08-06T07:23:20.000Z', snapshotId: 1, pob: 'eNpOLDSPARKY' };
    const oldest = { ...older, asOf: '2026-08-05T07:23:20.000Z', pob: 'eNpOLDEST' };
    const several = fakeDoors({ ladder: [{ ...one(), total: 3, rows: [older, row, oldest] }] });
    const build = await ask(several);
    expect(build).toEqual({
      ok: true,
      value: {
        game: 'poe2',
        text: { kind: 'code', text: 'eNpNEWSPARKY' },
        source: { kind: 'ladder', asOf: '2026-08-07T07:23:20.000Z' },
        asOf: '2026-08-07T07:23:20.000Z',
        notes: [
          'A ladder build of the league Forbidden Rites as of 2026-08-07 07:23 UTC, seen unchanged until 2026-08-07 07:23 UTC. The archive ended with the old harvest, nothing adds to it: the player can wear other things now',
        ],
      },
    });
    expect(JSON.stringify(build)).not.toMatch(/Account1|Character3/u);
    expect(several.asked).toEqual([
      ['player', { game: 'poe2', account: 'Account1#0001', name: 'Character3' }],
      [
        'ladder',
        {
          game: 'poe2',
          account: 'Account1#0001',
          name: 'Character3',
          limit: 10,
          offset: 0,
          includePob: true,
        },
      ],
    ]);

    const empty = fakeDoors({ ladder: [nothing(), nothing(), nothing()] });
    expect(refusalText(await ask(empty))).toBe(
      'not-found: The ladder archive of Path of Exile 2, league Forbidden Rites, is empty. The archive ended with the old harvest, nothing adds to it, so this says nothing about the player.\nhint: give an export code of the character as `code`, or a link to its build as `link`',
    );
  });

  it('that the archive lacks is named with the closest ones of that account', async () => {
    const doors = fakeDoors({ ladder: [nothing(), another()] });
    const text = refusalText(await ask(doors, 'Account1#0001/character3'));
    expect(text).toMatch(
      /^not-found: .*holds no row of that account and name\. The archive ended/u,
    );
    expect(text).toContain(
      'hint: the closest characters of that account in the archive: Character5.',
    );
    expect(doors.asked[2]).toEqual([
      'ladder',
      { game: 'poe2', account: 'Account1#0001', limit: 500, offset: 0, includePob: false },
    ]);
  });

  it('of an unknown account in an archive that holds others is never "no such player"', async () => {
    const doors = fakeDoors({ ladder: [nothing(), nothing(), another()] });
    const text = refusalText(await ask(doors));
    expect(text).toContain('holds no row of that account and name');
    expect(text).toContain('whoever came later is not in it');
    expect(text).not.toContain('is empty');
  });

  it('whose row has no code says so with its date', async () => {
    const rows = one().rows.map((row) => ({ ...row, pob: null }));
    const text = refusalText(await ask(fakeDoors({ ladder: [{ ...one(), rows }] })));
    expect(text).toMatch(/^not-found: .*as of 2026-08-07 07:23 UTC, its row has no export code/u);
  });

  it('gives the reason of the door when the archive is not open, at each of its reads', async () => {
    const closed = {
      ok: false,
      code: 'daemon-refused',
      message: 'the poe1 archive is unavailable: not opened',
    } as const;
    for (const before of [[], [nothing()], [nothing(), nothing()]]) {
      expect(refusalText(await ask(fakeDoors({ ladder: [...before, closed] })))).toBe(
        'daemon-refused: The ladder archive was not read, nothing was loaded. The answer was: the poe1 archive is unavailable: not opened\nhint: this says nothing about the player',
      );
    }
  });

  it('is an account and a name, anything else is asked of nobody and not repeated', async () => {
    const doors = fakeDoors();
    for (const ladder of [
      'Character3',
      '/Character3',
      'Account1#0001/',
      'a/b/c',
      `a/${'b'.repeat(129)}`,
    ]) {
      const text = refusalText(await ask(doors, ladder));
      expect(text).toMatch(/^bad-arguments: .*\nhint: `ladder`: `<account>\/<name>`/u);
      expect(text).not.toContain('Character3');
    }
    expect(doors.asked).toEqual([]);
  });

  it('ends with the reason of a caller who leaves between two reads', async () => {
    const leaves = new AbortController();
    const doors = fakeDoors({ ladder: [nothing()] });
    const reading = fromLadder({ ladder: PLAYER, game: 'poe2' }, doors.port, leaves.signal);
    await expect.poll(() => doors.asked.length).toBe(3);
    leaves.abort(new Error('the caller is gone'));
    await expect(reading).rejects.toThrow('the caller is gone');
  });
});
