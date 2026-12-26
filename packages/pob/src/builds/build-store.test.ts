// @layer unit. S40 R10, R12, AC37, AC52, S41 R3: the builds folder over files in memory: the newest file of an id held, broken files named and left, the longest unused removed, writes in turn.
import { describe, expect, it } from 'vitest';
import type { PobValue } from '../engine/protocol.ts';
import type { PobBuild } from './build.ts';
import { buildId } from './build-id.ts';
import { MAX_BUILDS } from './build-store.ts';
import { fileOf, given, memory, storeOver, xmlOf, type Given } from './build-store.testkit.ts';

const fromFile = (path: string, sizeBytes: number): Partial<Given> => ({
  source: { kind: 'file', path },
  fileStamp: { sizeBytes, modifiedAtMs: 12.5 },
});

describe('the build store', () => {
  it('gives a build back as it was put, after a new start too', async () => {
    const disk = memory();
    const label = 'Кольцо "ö" \uD83D\uDC8D – 1';
    const source = {
      kind: 'change',
      parent: 'b000000000000',
      changes: [
        { kind: 'config', option: 'enemyIsBoss', value: 'Uber' },
        { kind: 'main-skill', group: 2, skill: 1 },
        { kind: 'flask', slot: 'Flask 1', on: 'off' },
        { kind: 'stage', tree: 1, items: 2, skills: 3, config: 4 },
        { kind: 'passive', act: 'add', path: [{ id: 1, as: { effect: 2 } }], weaponSet: 0 },
        { kind: 'gem', act: 'remove', group: 1, place: 2, gem: 'Metadata/Items/Gems/A' },
        { kind: 'sets', items: 2 },
      ],
    } as const;
    const put = await storeOver(disk).put(given(1, { label, source }));
    expect(put).toEqual({
      ...{ id: buildId(xmlOf(1)), game: 'poe1', label, source, xml: xmlOf(1) },
      ...{ loadedAtMs: 1001, fileStamp: null, measured: null },
    } satisfies PobBuild);
    expect([...disk.held.keys()]).toEqual([fileOf(1)]);
    const restarted = storeOver(disk);
    expect(await restarted.get(put.id)).toEqual(put);
    const { xml, measured, ...listed } = put;
    expect([xml, measured]).toEqual([xmlOf(1), null]);
    expect(await restarted.list()).toEqual([listed]);
  });

  it('keeps an imported, a linked and a ladder build, and a record written before them', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const sources: readonly Given['source'][] = [
      { kind: 'xml' },
      { kind: 'import' },
      { kind: 'import', given: 'json' },
      { kind: 'link', site: 'pobbin', id: 'Example_Id-1' },
      { kind: 'ladder', asOf: '2026-12-14T07:00:00Z' },
    ];
    for (const [level, source] of sources.entries()) {
      await store.put(given(level, { source }));
    }
    const restarted = storeOver(disk);
    expect((await restarted.list()).map(({ source }) => source)).toEqual(sources.toReversed());
    expect(await restarted.broken()).toEqual([]);
  });

  it.each([
    // The parts before the last one can be its author's name.
    { kind: 'link', site: 'pobbin', id: 'u/SomebodysName/build' },
    { kind: 'import', name: 'SomebodysName' },
  ] as const)('stores no source that names a player: %o', async (source) => {
    const disk = memory();
    const put = storeOver(disk).put({ ...given(1), source });
    const error: unknown = await put.then(
      () => null,
      (e: unknown) => e,
    );
    expect(String(error)).toBe(`Error: the build ${buildId(xmlOf(1))} cannot be stored`);
    expect([...disk.held.keys()]).toEqual([]);
  });

  it('keeps what the parent of a build lost, a record without it still reads', async () => {
    const disk = memory();
    const item = { slot: 'Weapon 1', name: 'Bogus Bow', why: 'unread', set: 2 } as const;
    const lost = [{ ...item, since: 'b000000000000' }];
    const source = { kind: 'change', parent: 'b000000000000', changes: [] } as const;
    const put = await storeOver(disk).put(given(1, { source, lost }));
    const old = await storeOver(disk).put(given(2));
    expect(put.lost).toEqual(lost);
    expect(await storeOver(disk).get(put.id)).toEqual(put);
    expect(await storeOver(disk).get(old.id)).not.toHaveProperty('lost');
    expect((await storeOver(disk).put(given(1, { label: 'again' }))).lost).toEqual(lost);
  });

  it('takes the file of the newest load, and keeps it for a code, a text or a change back', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const first = await store.put(given(1, { label: 'one', ...fromFile('C:\\a.xml', 10) }));
    const { source, fileStamp } = fromFile('C:\\b.xml', 20);
    const again = await store.put(
      given(1, { label: 'two', xml: xmlOf(1, 'other notes'), ...fromFile('C:\\b.xml', 20) }),
    );
    expect(first.loadedAtMs).toBe(1001);
    expect(again).toEqual({ ...first, label: 'two', source, fileStamp, loadedAtMs: 1002 });
    const changedBack = { kind: 'change', parent: 'b000000000000', changes: [] } as const;
    const noFile: readonly Given['source'][] = [{ kind: 'code' }, { kind: 'xml' }, changedBack];
    for (const [index, other] of noFile.entries()) {
      const held = { ...again, label: other.kind, loadedAtMs: 1003 + index };
      expect(await store.put(given(1, { label: other.kind, source: other }))).toEqual(held);
      expect(await storeOver(disk).get(first.id)).toEqual(held);
    }
  });

  it('takes a character for his own once his account gave it, and never back', async () => {
    const store = storeOver(memory());
    const sources = [{ kind: 'import', given: 'json' }, { kind: 'import' }] as const;
    const kept: unknown[] = [];
    for (const source of [...sources, sources[0]]) {
      kept.push((await store.put(given(1, { source }))).source);
    }

    expect(kept).toEqual([sources[0], sources[1], sources[1]]);
  });

  it('lists a build that was loaded again as the newest, under an equal label too', async () => {
    const disk = memory();
    const store = storeOver(disk);
    await store.put(given(1));
    await store.put(given(2));
    await store.put(given(1));
    for (const lists of [store, storeOver(disk)]) {
      expect((await lists.list()).map(({ label }) => label)).toEqual(['build 1', 'build 2']);
    }
  });

  it('skips a broken file, names it and leaves its bytes', async () => {
    const good = memory();
    await storeOver(good).put(given(1));
    const whole = good.held.get(fileOf(1)) ?? '';
    const planted = {
      [fileOf(1)]: whole,
      [fileOf(2)]: whole.slice(0, 40),
      [fileOf(3)]: whole,
      [fileOf(4)]: '\u00FF',
      [fileOf(5)]: '',
      'other.json': '{}',
      'readme.txt': 'mine',
    };
    const disk = memory(planted);
    disk.failing.set(`readBytes other.json`, 'EACCES');
    const store = storeOver(disk);
    expect((await store.list()).map(({ label }) => label)).toEqual(['build 1']);
    expect(await store.broken()).toEqual([
      { file: fileOf(2), reason: 'it holds no stored build' },
      { file: fileOf(3), reason: 'it holds the build of another file name' },
      { file: fileOf(4), reason: 'it is not UTF-8' },
      { file: fileOf(5), reason: 'it holds no stored build' },
      { file: 'other.json', reason: 'EACCES' },
    ]);
    expect(await store.get(buildId(xmlOf(2)))).toBeNull();
    expect(Object.fromEntries(disk.held)).toEqual(planted);
    await store.put(given(2));
    expect(await store.get(buildId(xmlOf(2)))).toMatchObject({ label: 'build 2' });
    expect((await store.broken()).map(({ file }) => file)).not.toContain(fileOf(2));
  });

  it('keeps 200 builds and drops the one unused for longest', async () => {
    const disk = memory();
    const store = storeOver(disk);
    for (let level = 1; level <= MAX_BUILDS; level += 1) {
      await store.put(given(level));
    }
    await store.get(buildId(xmlOf(1)));
    await store.put(given(2));
    await store.put(given(1000));
    expect(MAX_BUILDS).toBe(200);
    expect(disk.held.size).toBe(200);
    expect(await store.get(buildId(xmlOf(3)))).toBeNull();
    for (const kept of [1, 2, 4, 1000]) {
      expect(await store.get(buildId(xmlOf(kept))), String(kept)).not.toBeNull();
    }
    const levels = (await store.list()).map(({ label }) => label);
    expect([levels.at(0), levels.at(-1)]).toEqual(['build 1000', 'build 1']);
  });

  it('names a file that cannot be removed, and the load that met it is answered', async () => {
    const disk = memory();
    const store = storeOver(disk);
    for (let level = 1; level <= MAX_BUILDS; level += 1) {
      await store.put(given(level));
    }
    disk.failing.set(`removeFile ${fileOf(1)}`, 'EBUSY');
    expect((await store.put(given(1000))).label).toBe('build 1000');
    expect(await store.broken()).toEqual([
      { file: fileOf(1), reason: 'it cannot be removed: EBUSY' },
    ]);
    disk.failing.clear();
    await store.put(given(1001));
    expect(disk.held.size).toBe(200);
    expect(await store.broken()).toEqual([]);
  });

  it('takes two writes of one id and of two ids at once, each file whole', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const [one, two] = await Promise.all([
      store.put(given(1, { label: 'one' })),
      store.put(given(1, { label: 'two' })),
      store.put(given(2)),
    ]);
    expect([one.label, two.label]).toEqual(['one', 'two']);
    expect(new Set(disk.held.keys())).toEqual(new Set([fileOf(1), fileOf(2)]));
    expect((await storeOver(disk).get(one.id))?.label).toBe('two');
  });

  it('answers a failed write with the error, holds no build of it and goes on', async () => {
    const disk = memory();
    const store = storeOver(disk);
    disk.failing.set(`replaceFile ${fileOf(1)}.tmp`, 'ENOSPC');
    await expect(store.put(given(1))).rejects.toThrow('ENOSPC');
    expect(await store.list()).toEqual([]);
    expect([...disk.held.keys()]).toEqual([`${fileOf(1)}.tmp`]);
    const restarted = storeOver(disk);
    expect(await restarted.list()).toEqual([]);
    expect(disk.held.size).toBe(0);
  });

  it('writes nothing it could not read back', async () => {
    const disk = memory();
    const changes = [{ kind: 'config', option: 'x', value: Infinity }] as const;
    await expect(
      storeOver(disk).put(given(1, { source: { kind: 'change', parent: 'b', changes } })),
    ).rejects.toThrow('cannot be stored');
    expect(disk.held.size).toBe(0);
  });

  it('fails by name while the folder cannot be read, and reads it at the next call', async () => {
    const disk = memory();
    await storeOver(disk).put(given(1));
    const store = storeOver(disk);
    disk.failing.set('listNames ', 'EACCES');
    await expect(store.list()).rejects.toThrow('the builds folder cannot be read: EACCES');
    disk.failing.clear();
    expect(await store.list()).toHaveLength(1);
  });

  it('keeps a build whose file cannot be read now, and writes it whole when it is loaded again', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const { id, source, fileStamp } = await store.put(given(1, fromFile('C:\\a.xml', 10)));
    disk.failing.set(`readBytes ${fileOf(1)}`, 'EBUSY');
    await expect(store.get(id)).rejects.toThrow(`the stored build ${id} cannot be read: EBUSY`);
    disk.failing.clear();
    expect(await store.get(id)).toMatchObject({ id });
    disk.held.delete(fileOf(1));
    await store.put(given(1, { label: 'again' }));
    expect(await store.get(id)).toMatchObject({ label: 'again', source, fileStamp });
  });

  const MEASURED = {
    pin: 'a'.repeat(40),
    outputs: new Map<string, PobValue>([
      ['Life', 1234.567_890_123_456_7],
      ['ColdMaximumHitTaken', Infinity],
      ['Lowest', -Infinity],
      ['Ratio', Number.NaN],
      ['Zero', 0],
      ['Shown', 'infinite'],
      ['Flag', false],
    ]),
  };

  it('gives every output back as itself after a new start, infinite and not a number too', async () => {
    const disk = memory();
    const { id } = await storeOver(disk).put(given(1));

    expect(await storeOver(disk).setMeasured(id, MEASURED)).toBe(true);

    const restarted = storeOver(disk);
    const read = await restarted.get(id);
    expect(read?.measured?.pin).toBe(MEASURED.pin);
    expect(Object.fromEntries(read?.measured?.outputs ?? [])).toEqual(
      Object.fromEntries(MEASURED.outputs),
    );
    expect(Object.keys((await restarted.list())[0] ?? {})).not.toContain('measured');
    expect(Object.keys((await restarted.list())[0] ?? {})).not.toContain('xml');
  });

  it('keeps what was measured through another load of the build, until it is measured anew', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const { id } = await store.put(given(1));
    await store.setMeasured(id, MEASURED);

    expect((await store.put(given(1, { label: 'again' }))).measured).toEqual(MEASURED);

    const anew = { pin: 'b'.repeat(40), outputs: new Map([['Life', 1]]) };
    await store.setMeasured(id, anew);
    expect(await storeOver(disk).get(id)).toMatchObject({ label: 'again', measured: anew });
  });

  it('keeps which checkout made an import when another one measures it, until it is imported anew', async () => {
    const store = storeOver(memory());
    const asImport = { source: { kind: 'import' } } as const;
    const { id } = await store.put(given(1, asImport));
    await store.setMeasured(id, MEASURED);
    const anew = { pin: 'b'.repeat(40), outputs: new Map([['Life', 1]]) };
    await store.setMeasured(id, anew);
    expect(await store.get(id)).toMatchObject({ importedWith: MEASURED.pin, measured: anew });

    await store.put(given(1, { ...asImport, importedWith: anew.pin }));
    expect(await store.get(id)).toMatchObject({ importedWith: anew.pin });
  });

  it('writes no numbers for a build it does not hold', async () => {
    const disk = memory();

    expect(await storeOver(disk).setMeasured('b000000000000', MEASURED)).toBe(false);

    expect(disk.held.size).toBe(0);
  });

  it('reads a build that was written before it kept numbers', async () => {
    const id = buildId(xmlOf(1));
    const old = { ...given(1), loadedAtMs: 7 };
    const disk = memory({ [fileOf(1)]: JSON.stringify(old) });

    expect(await storeOver(disk).get(id)).toEqual({ ...old, measured: null });
    expect(await storeOver(disk).broken()).toEqual([]);
  });

  it('asks the disk for no id it does not hold', async () => {
    const disk = memory({ '..\\secret.json': '{}' });
    const store = storeOver(disk);
    await store.list();
    disk.failing.set('readBytes ..\\secret.json', 'EPERM');
    expect(await store.get('..\\secret')).toBeNull();
  });
});
