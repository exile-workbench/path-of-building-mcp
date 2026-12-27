// @layer module. The daemon's own import of a character: the main skill and the config of his earlier state in it, one a character, outside his builds, his lines and what plugins are told.
import { describe, expect, it } from 'vitest';
import { fakeDoors } from '../doors/doors.testkit.ts';
import type { EngineRequest } from '../engine/protocol.ts';
import { twoGroups } from './commands.testkit.ts';
import { importing, NAME, ofCharacter } from './importing.testkit.ts';

type Bench = ReturnType<typeof importing>;

const ID = /b[0-9a-f]{12}/u;
const atOnce = async (): Promise<void> => Promise.resolve();
const importNow = async (
  t: Bench,
  {
    idle = atOnce,
    signal = new AbortController().signal,
  }: { idle?: typeof atOnce; signal?: AbortSignal } = {},
) => t.pob.refreshCharacter({ name: NAME, idle }, signal);
/** With the older ones let go, as once nothing measures on them. */
const refresh = async (t: Bench): Promise<void> => {
  const done = await importNow(t);
  if (!done.ok) {
    throw new Error(done.error.message);
  }
  await done.value.dropOlder();
};
const rigged = (): Bench => {
  const t = importing(fakeDoors(), twoGroups());
  t.answer();
  return t;
};
const loadedId = async (t: Bench, xml: string): Promise<string> =>
  ID.exec(await t.text('load', { xml }))?.[0] ?? 'none';
const listed = async (t: Bench) => t.deps.builds.list();
const autosOf = async (t: Bench): Promise<readonly string[]> =>
  (await listed(t)).filter(({ auto }) => auto === true).map(({ id }) => id);

describe('the import the daemon makes by itself', () => {
  it('stands on the main skill and the config he left the character with, his builds and lines untouched', async () => {
    const t = rigged();
    const saved = await loadedId(t, ofCharacter('saved'));
    const changes = [
      { kind: 'main-skill', skill: '#1.2' },
      { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
    ];
    const chosen = ID.exec(await t.text('change', { build_id: saved, changes }))?.[0] ?? 'none';
    const his = await listed(t);
    const lines = await t.deps.lines.counts();

    await refresh(t);

    const [proposal, bare, ...rest] = await listed(t);
    expect(rest).toEqual(his);
    expect([proposal?.auto, bare?.auto]).toEqual([true, true]);
    expect(bare?.source).toEqual({ kind: 'import' });
    expect(proposal?.source).toMatchObject({
      ...{ kind: 'change', parent: bare?.id },
      changes: [
        { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
        { kind: 'main-skill', group: 1, skill: 2 },
      ],
    });
    expect(proposal?.label).toContain('Lightning Rod');
    // His lines and the plugins know of nothing new: his last choice stays the earlier state.
    expect(await t.deps.lines.counts()).toEqual(lines);
    expect(await t.deps.lines.lineOf(bare?.id ?? '')).toBeNull();
    const line = (await t.deps.lines.lineOf(chosen)) ?? '';
    expect(await t.deps.lines.earlier(line)).toMatchObject({ value: { id: chosen } });
    expect(t.loaded).toEqual([]);
    expect(JSON.stringify([...t.disk.files.values(), ...t.logged])).not.toContain(NAME);
  });

  it('stands on his standing state, whatever he chose later', async () => {
    const t = rigged();
    const saved = await loadedId(t, ofCharacter('saved'));
    const changed = async (id: string, change: object): Promise<string> =>
      ID.exec(await t.text('change', { build_id: id, changes: [change] }))?.[0] ?? 'none';
    const right = await changed(saved, { kind: 'main-skill', skill: '#1.2' });
    await t.text('state', { build_id: saved, state_build_id: right });
    await changed(saved, { kind: 'config', option: 'enemyIsBoss', value: 'Uber' });

    await refresh(t);

    expect((await listed(t))[0]?.source).toMatchObject({
      changes: [{ kind: 'main-skill', group: 1, skill: 2 }],
    });
  });

  it('takes the place of the older one of the same character, never of another one or of a build of his', async () => {
    const t = rigged();
    const own = await loadedId(t, ofCharacter('mine'));
    t.becomes(ofCharacter('alt', 'f'.repeat(40)));
    await refresh(t);
    const alt = await autosOf(t);
    t.becomes(ofCharacter('level 70'));
    await refresh(t);
    const older = (await autosOf(t)).filter((id) => !alt.includes(id));
    t.becomes(ofCharacter('level 71'));
    await refresh(t);

    const now = await autosOf(t);
    expect(older).toHaveLength(1);
    expect(now).toHaveLength(2);
    expect(now).toEqual(expect.arrayContaining([...alt]));
    expect(now).not.toContain(older[0]);
    expect((await listed(t)).map(({ id }) => id)).toContain(own);
  });

  it('leaves the older ones until they are let go, and asks no engine before it may', async () => {
    const t = rigged();
    await refresh(t);
    const older = await autosOf(t);
    t.becomes(ofCharacter('level 71'));
    const idle = Promise.withResolvers<undefined>();
    const before = t.requests.length;
    const importing71 = importNow(t, {
      idle: async () => {
        await idle.promise;
      },
    });
    await expect.poll(() => t.asked.filter(([door]) => door === 'character')).toHaveLength(2);
    expect(t.requests).toHaveLength(before);

    idle.resolve(undefined);
    const done = await importing71;
    expect(done).toMatchObject({ ok: true, value: { older } });
    expect(await autosOf(t)).toEqual(expect.arrayContaining([...older]));
    await (done.ok ? done.value.dropOlder() : undefined);
    const now = await autosOf(t);
    expect(now).toHaveLength(1);
    expect(now).not.toEqual(older);
  });

  /** A character he left on another main skill, imported once, one level later. */
  const chosenThenLevelled = async () => {
    const t = rigged();
    const saved = await loadedId(t, ofCharacter('saved'));
    await t.text('change', { build_id: saved, changes: [{ kind: 'main-skill', skill: '#1.2' }] });
    await refresh(t);
    t.becomes(ofCharacter('level 71'));
    return { t, held: await listed(t) };
  };
  const isCarry = (request: EngineRequest): boolean =>
    request.op === 'measure' && request.changes.some(({ kind }) => kind === 'main-skill');

  it('holds nothing when his main skill cannot be carried over in time, and all of it at the next try', async () => {
    const { t, held } = await chosenThenLevelled();
    t.breaks(isCarry);
    expect(await importNow(t)).toMatchObject({ ok: false, error: { code: 'engine-timeout' } });
    expect(await listed(t)).toEqual(held);

    t.breaks(() => false);
    await refresh(t);
    const [proposal, bare] = await listed(t);
    expect(proposal?.label).toContain('Lightning Rod');
    expect(proposal?.source).toMatchObject({ parent: bare?.id });
    expect(held.map(({ id }) => id)).not.toContain(bare?.id);
  });

  it('holds nothing when it is aborted before his main skill is carried over', async () => {
    const { t, held } = await chosenThenLevelled();
    const caller = new AbortController();
    t.breaks((request) => {
      if (isCarry(request)) {
        caller.abort(new Error('the daemon stops'));
      }
      return false;
    });
    await expect(importNow(t, { signal: caller.signal })).rejects.toThrow('the daemon stops');
    expect(await listed(t)).toEqual(held);
  });

  it.each(['earlier', 'get'] as const)(
    'holds nothing while the file that may hold his choice cannot be read (%s)',
    async (part) => {
      const { t, held } = await chosenThenLevelled();
      Object.assign(part === 'get' ? t.deps.states : t.deps.lines, {
        [part]: async () =>
          Promise.resolve({ kind: 'unreadable', file: 'l.json', reason: 'EBUSY' }),
      });
      expect(await importNow(t)).toMatchObject({ ok: false, error: { code: 'file-unreadable' } });
      expect(await listed(t)).toEqual(held);
    },
  );

  it('is refused in the words of the door, and every build stays', async () => {
    const message = 'the login ended';
    const refusal = { ok: false, code: 'daemon-refused', message } as const;
    const t = importing(fakeDoors({ character: [refusal] }));
    const own = await loadedId(t, ofCharacter('mine'));

    const refused = await importNow(t);
    expect(refused.ok ? '' : refused.error.message).toContain(message);
    expect((await listed(t)).map(({ id }) => id)).toEqual([own]);
  });
});
