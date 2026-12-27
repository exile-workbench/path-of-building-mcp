// @layer unit
// The build behind a link: its source, what its reader has to know, and the door's refusals.
import {
  AgentBuildSiteAnswerSchema,
  AgentBuildSiteRefusalSchema,
} from '@exile-workbench/contracts';
import type { AgentBuildSiteAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { nobodyLeaves, fakeDoors, refusalText } from '../doors/doors.testkit.ts';
import { fromLink } from './link.ts';

const LINK = 'https://pobb.in/u/Author1/aBc-12';

const answered = (over: Partial<AgentBuildSiteAnswer> = {}): AgentBuildSiteAnswer =>
  AgentBuildSiteAnswerSchema.parse({
    ok: true,
    site: 'pobbin',
    game: 'poe2',
    id: 'Author1/aBc-12',
    code: ' eNpCODE\n',
    fetchedAt: '2026-12-14T07:00:00.000Z',
    ...over,
  });

const read = async (answer: AgentBuildSiteAnswer) =>
  fromLink({ link: LINK }, fakeDoors({ buildSite: [answer] }).port, nobodyLeaves());

describe('a build link', () => {
  it('gives the code with the site and the last part of the id, and no author', async () => {
    const build = await read(answered());
    expect(build).toEqual({
      ok: true,
      value: {
        game: 'poe2',
        text: { kind: 'code', text: 'eNpCODE' },
        source: { kind: 'link', site: 'pobbin', id: 'aBc-12' },
        asOf: '2026-12-14T07:00:00.000Z',
        notes: [
          'The site pobbin gave this build at 2026-12-14 07:00 UTC. A later change of it there is not in it',
        ],
      },
    });
    expect(JSON.stringify(build)).not.toContain('Author1');
  });

  it('takes a body that is XML as XML', async () => {
    expect(await read(answered({ code: '\n<PathOfBuilding2/>' }))).toMatchObject({
      value: { text: { kind: 'xml', text: '<PathOfBuilding2/>' } },
    });
  });

  it('whose build is of the other game is loaded as that one and says so', async () => {
    expect(await read(answered({ game: 'poe1', linkGame: 'poe2' }))).toMatchObject({
      value: {
        game: 'poe1',
        notes: [
          expect.anything(),
          'WARNING: the link is one of Path of Exile 2, the build behind it is of Path of Exile 1 and is loaded as that',
        ],
      },
    });
  });

  it('with an address per game says which one gave the build', async () => {
    expect(await read(answered({ site: 'poeninja', game: 'poe1', askedAs: 'poe1' }))).toMatchObject(
      {
        value: {
          notes: [
            expect.anything(),
            'The site has an address for each game and the link does not say which: that of Path of Exile 1 gave this build',
          ],
        },
      },
    );
  });

  it('that gives no build keeps the code, the words and the wait of the door', async () => {
    const refusals = [
      'link-unknown',
      'needs-browser',
      'not-found',
      'site-wait',
      'site-down',
      'not-a-build',
      'off',
    ].map((code) =>
      AgentBuildSiteRefusalSchema.parse({
        ok: false,
        code,
        message: `words of ${code}`,
        ...(code === 'site-wait' ? { retryAfterS: 60 } : {}),
      }),
    );
    const { port } = fakeDoors({ buildSite: refusals });
    for (const { code } of refusals) {
      const hint = code === 'site-wait' ? 'wait 60 s, then give the same call again' : 'none';
      expect(refusalText(await fromLink({ link: LINK }, port, nobodyLeaves()))).toBe(
        `${code}: words of ${code}\nhint: ${hint}`,
      );
    }
  });

  it('that is empty or too long is asked of nobody and not repeated', async () => {
    const doors = fakeDoors();
    for (const link of ['', `https://pobb.in/${'a'.repeat(500)}`]) {
      const text = refusalText(await fromLink({ link }, doors.port, nobodyLeaves()));
      expect(text).toMatch(/^bad-arguments: The link is empty or longer/u);
      expect(text).not.toContain('pobb.in');
    }
    expect(doors.asked).toEqual([]);
  });

  it('to a site that lets no program in is asked of nobody', async () => {
    const doors = fakeDoors();
    const link = 'https://mobalytics.gg/poe-2/builds/some-build';
    expect(refusalText(await fromLink({ link }, doors.port, nobodyLeaves()))).toMatch(
      /^needs-browser: mobalytics\.gg answers no program/u,
    );
    expect(doors.asked).toEqual([]);
  });

  it('ends with the reason of a caller who leaves', async () => {
    const leaves = new AbortController();
    const reading = fromLink({ link: LINK }, fakeDoors({ buildSite: [] }).port, leaves.signal);
    leaves.abort(new Error('the caller is gone'));
    await expect(reading).rejects.toThrow('the caller is gone');
  });
});
