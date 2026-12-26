// @layer unit. S40 R31, AC66: the daemon's own imports in the builds folder: beside his 200, his once he loads or changes one.
import { describe, expect, it } from 'vitest';
import { buildId } from './build-id.ts';
import { MAX_AUTO, MAX_BUILDS } from './build-store.ts';
import { fileOf, given, memory, storeOver, xmlOf } from './build-store.testkit.ts';

describe("the daemon's own imports", () => {
  it('are kept beside his 200 builds, a few of them alone', async () => {
    const disk = memory();
    const store = storeOver(disk);
    for (let level = 1; level <= MAX_BUILDS; level += 1) {
      await store.put(given(level));
    }
    for (let level = 1; level <= MAX_AUTO + 5; level += 1) {
      await store.put(given(1000 + level, { source: { kind: 'import' }, auto: true }));
    }
    for (const lists of [store, storeOver(disk)]) {
      const held = await lists.list();
      const autos = held.filter(({ auto }) => auto === true).map(({ label }) => label);
      expect(held.length - autos.length).toBe(MAX_BUILDS);
      expect([autos.length, autos.at(-1)]).toEqual([MAX_AUTO, 'build 1006']);
    }
    expect(disk.held.size).toBe(MAX_BUILDS + MAX_AUTO);
  });

  it('are held whole or not at all: a stop between two files leaves no import without what was carried over', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const bare = given(1, { source: { kind: 'import' } });
    const carried = given(2, { source: { kind: 'change', parent: bare.id, changes: [] } });
    disk.failing.set(`replaceFile ${fileOf(1)}.tmp`, 'ENOSPC');
    await expect(store.putAuto([bare, carried])).rejects.toThrow('ENOSPC');
    expect((await store.list()).map(({ id }) => id)).toEqual([carried.id]);

    disk.failing.clear();
    await store.putAuto([bare, carried]);
    const held = await storeOver(disk).list();
    expect(held.map(({ id, auto }) => [id, auto])).toEqual([
      [carried.id, true],
      [bare.id, true],
    ]);
  });

  it('become his at his own load of it, never the other way round', async () => {
    const store = storeOver(memory());
    const source = { kind: 'import' } as const;
    const auto = { source, auto: true } as const;
    expect((await store.put(given(1, auto))).auto).toBe(true);
    expect((await store.put(given(1, auto))).auto).toBe(true);
    expect(await store.put(given(1, { source }))).not.toHaveProperty('auto');
    expect(await store.put(given(1, auto))).not.toHaveProperty('auto');

    const his = await store.put(given(2, { source: { kind: 'import', given: 'json' } }));
    expect(await store.put(given(2, auto))).not.toHaveProperty('auto');
    await store.dropAuto([his.id, buildId(xmlOf(1)), 'b000000000000']);
    expect(await store.list()).toHaveLength(2);
  });

  it('become his with what he changed, up to the import, and drops the rest when asked', async () => {
    const disk = memory();
    const store = storeOver(disk);
    const changeOf = (parent: string) => ({ kind: 'change', parent, changes: [] }) as const;
    const bare = await store.put(given(1, { source: { kind: 'import' }, auto: true }));
    const carried = await store.put(given(2, { source: changeOf(bare.id), auto: true }));
    const other = await store.put(given(3, { source: { kind: 'import' }, auto: true }));
    const his = await store.put(given(4, { source: changeOf(carried.id) }));

    await store.dropAuto([bare.id, carried.id, other.id, his.id]);

    for (const lists of [store, storeOver(disk)]) {
      const held = await lists.list();
      expect(held.map(({ id }) => id)).toEqual([his.id, carried.id, bare.id]);
      expect(held.filter(({ auto }) => auto === true)).toEqual([]);
    }
  });
});
