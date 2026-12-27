// @layer unit
// A ladder player out of the store of met players: his build with its date, the archive's when that is newer, and what the store says where it has none.
import { AgentBuildsAnswerSchema } from '@exile-workbench/contracts';
import type { MetPlayer } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { nobodyLeaves, fakeDoors, recorded, refusalText } from '../doors/doors.testkit.ts';
import { fromLadder } from './ladder.ts';

const FILE = 'agent-builds.json';
const one = () => recorded(FILE, 'accountResponse', AgentBuildsAnswerSchema);
const nothing = () => recorded(FILE, 'emptyResponse', AgentBuildsAnswerSchema);

const MET_AT = Date.UTC(2026, 11, 26, 8);
const HELD = {
  ...{ state: 'held', league: 'Forbidden Rites', code: 'eNpSTORE' },
  ...{ takenAtMs: MET_AT, changedAtMs: null },
} as const satisfies MetPlayer;
const ASKED = {
  ...{ state: 'no-code', metAtMs: MET_AT, isAsked: true, reason: 'It is asked for now.' },
} as const satisfies MetPlayer;
const BROKEN = { ok: false, code: 'daemon-refused', message: 'the plugin failed' } as const;

type Script = NonNullable<Parameters<typeof fakeDoors>[0]>;
type Ladder = NonNullable<Script['ladder']>;

const EMPTY = (): Ladder => [nothing(), nothing(), nothing()];
const ask = async (player: MetPlayer | typeof BROKEN, ladder: Ladder = EMPTY()) => {
  const met = 'state' in player ? ({ ok: true, player } as const) : player;
  const { port } = fakeDoors({ player: [met], ladder });
  return fromLadder({ ladder: 'Account1#0001/Character3', game: 'poe2' }, port, nobodyLeaves());
};

describe('a player of the store of met players', () => {
  it('is loaded with the date of his state, whatever the archive answers', async () => {
    for (const ladder of [EMPTY(), [one()], [BROKEN]]) {
      expect(await ask(HELD, ladder)).toEqual({
        ok: true,
        value: {
          game: 'poe2',
          text: { kind: 'code', text: 'eNpSTORE' },
          source: { kind: 'ladder', asOf: '2026-12-26T08:00:00.000Z' },
          asOf: '2026-12-26T08:00:00.000Z',
          notes: [
            'A ladder build of the league Forbidden Rites as of 2026-12-26 08:00 UTC, out of the store of met players: the player can wear other things now',
          ],
        },
      });
    }
  });

  it('of an older state than the archive has gives way to it', async () => {
    const old = { ...HELD, takenAtMs: Date.UTC(2026, 6, 1) };
    expect(await ask(old, [one()])).toMatchObject({
      value: { text: { text: 'eNpNEWSPARKY' } },
    });
  });

  it('is loaded where the newer row of the archive has no code', async () => {
    const old = { ...HELD, takenAtMs: Date.UTC(2026, 6, 1) };
    const rows = one().rows.map((row) => ({ ...row, pob: null }));
    expect(await ask(old, [{ ...one(), rows }])).toMatchObject({
      value: { text: { text: 'eNpSTORE' } },
    });
  });

  it('seen in a later state without a code says so', async () => {
    expect(await ask({ ...HELD, changedAtMs: Date.UTC(2026, 11, 27, 9) })).toMatchObject({
      value: {
        notes: [
          expect.anything(),
          expect.stringMatching(/^WARNING: .* at 2026-12-27 09:00 UTC, and has no code of it/u),
        ],
      },
    });
  });

  it('met without a code says why and when to ask again', async () => {
    const text = refusalText(await ask(ASKED));
    expect(text).toMatch(
      /^not-found: The store of met players has met this one, last at 2026-12-26 08:00 UTC, and holds no export code\. It is asked for now\. The ladder archive/u,
    );
    expect(text).toContain('hint: give the same call again in a minute or two');
    expect(refusalText(await ask({ ...ASKED, isAsked: false }))).toContain(
      'hint: give an export code',
    );
  });

  it('met without a code is the older build of the archive, which says what is newer', async () => {
    expect(await ask(ASKED, [one()])).toMatchObject({
      value: { notes: [expect.anything(), expect.stringContaining('It is asked for now.')] },
    });
  });

  it('nobody has met is named with the closest of his account, a broken store with its reason', async () => {
    const text = refusalText(await ask({ state: 'unknown', names: ['Character5', 'Other'] }));
    expect(text).toMatch(
      /^not-found: The store of met players holds nobody of that account and name\./u,
    );
    expect(text).toContain('hint: the closest characters of that account in the store: Character5');
    expect(refusalText(await ask(BROKEN))).toMatch(
      /^not-found: The store of met players was not read: the plugin failed\. The ladder archive/u,
    );
  });
});
