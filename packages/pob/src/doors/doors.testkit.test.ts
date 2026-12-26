// @layer unit. S43 R2: the fake doors give the recorded answer of the game asked or a test's own in order, keep what was asked, and leave a caller nobody answers waiting until he goes.
import { describe, expect, it } from 'vitest';
import { fakeDoors, nobodyLeaves } from './doors.testkit.ts';

describe('the fake doors', () => {
  it('answer the recording of the game and keep what was asked', async () => {
    const { port, asked } = fakeDoors();
    const signal = nobodyLeaves();

    const poe1 = await port.character({ game: 'poe1', name: 'Character2' }, signal);
    const poe2 = await port.character({ game: 'poe2', name: 'Character1' }, signal);

    expect([poe1.ok && 'game' in poe1, poe2.ok && 'game' in poe2]).toEqual([false, true]);
    expect(await port.characters({ game: 'poe2' }, signal)).toMatchObject({ ok: true });
    expect(await port.buildSite({ link: 'https://pobb.in/a' }, signal)).toMatchObject({ ok: true });
    const ladder = { game: 'poe2', limit: 1, offset: 0, includePob: true } as const;
    expect(await port.ladder(ladder, signal)).toMatchObject({ ok: true, total: 1 });
    expect(asked).toEqual([
      ['character', { game: 'poe1', name: 'Character2' }],
      ['character', { game: 'poe2', name: 'Character1' }],
      ['characters', { game: 'poe2' }],
      ['buildSite', { link: 'https://pobb.in/a' }],
      ['ladder', ladder],
    ]);
  });

  it('play the answers of a test in order, the other doors stay with their recording', async () => {
    const wait = { ok: false, code: 'daemon-refused', message: 'budget', retryAfterS: 60 } as const;
    const off = { ok: false, code: 'off', message: 'the part is off' } as const;
    const { port } = fakeDoors({ characters: [wait, off] });
    const signal = nobodyLeaves();

    expect(await port.characters({ game: 'poe1' }, signal)).toEqual(wait);
    expect(await port.characters({ game: 'poe1' }, signal)).toEqual(off);
    expect(await port.buildSite({ link: 'https://pobb.in/a' }, signal)).toMatchObject({ ok: true });
  });

  it('with no answer left reject once the caller goes, and one who is gone asks nothing', async () => {
    const { port, asked } = fakeDoors({ characters: [] });
    const caller = new AbortController();
    const open = port.characters({ game: 'poe1' }, caller.signal);
    caller.abort(new Error('the caller went'));

    await expect(open).rejects.toThrow('the caller went');
    await expect(port.characters({ game: 'poe1' }, caller.signal)).rejects.toThrow(
      'the caller went',
    );
    expect(asked).toHaveLength(1);
  });
});
