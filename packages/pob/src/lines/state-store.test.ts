// @layer unit. The files of the standing states over a disk in memory, beside those of the lines.
import { describe, expect, it } from 'vitest';
import { createChains } from '../files/chains.ts';
import { MemoryDisk } from '../save/disk.testkit.ts';
import { createLineStore } from './line-store.ts';
import { createStateStore, MAX_STATES } from './state-store.ts';

const DIR = 'C:\\data\\pob\\lines';
const LINE = 'l0123456789ab';
const PATH = `${DIR}\\${LINE}.state`;
const STATE = { id: 'b1', label: 'the right one', xml: '<PathOfBuilding2/>' } as const;

/** As a new start of the daemon has them: nothing of the last one but the disk. */
const storesOver = (disk: MemoryDisk) => {
  const deps = {
    files: { ...disk.files, writeBytes: disk.files.writeFlushed },
    ...{ dir: DIR, clock: { nowMs: () => 1000 }, inTurn: createChains().inTurn },
  };
  return { states: createStateStore(deps), lines: createLineStore(deps) };
};

describe('a standing state', () => {
  it('is held over a restart until it is cleared, and the line store does not take its file for a line', async () => {
    const disk = new MemoryDisk();
    const { states } = storesOver(disk);
    expect(await states.get(LINE)).toEqual({ kind: 'none' });
    expect(await states.set(LINE, STATE)).toEqual({ ok: true, value: true });
    const after = storesOver(disk);
    expect(await after.lines.broken()).toEqual([]);
    expect(await after.lines.counts()).toEqual({ files: 0, bytes: 0 });
    expect(await after.states.get(LINE)).toEqual({ kind: 'held', value: { ...STATE, atMs: 1000 } });
    await after.states.clear(LINE);
    await after.states.clear(LINE);
    expect(disk.paths()).toEqual([]);
  });

  it('is called broken with its file, and a new one takes its place', async () => {
    const { states } = storesOver(new MemoryDisk({ [PATH]: '{"id":' }));
    expect(await states.get(LINE)).toEqual({
      ...{ kind: 'broken', file: `${LINE}.state`, reason: 'it holds no state' },
    });
    await states.set(LINE, STATE);
    expect(await states.get(LINE)).toMatchObject({ kind: 'held' });
  });

  it('stays when its file cannot be removed, and the call fails', async () => {
    const disk = new MemoryDisk();
    const { states } = storesOver(disk);
    await states.set(LINE, STATE);
    disk.start([{ call: 0, moment: 'before', act: { kind: 'fail', code: 'EBUSY' } }]);
    await expect(states.clear(LINE)).rejects.toThrow('EBUSY');
    expect(await states.get(LINE)).toMatchObject({ kind: 'held' });
  });

  it('stays whole when the process ends before the rename', async () => {
    const disk = new MemoryDisk();
    const { states } = storesOver(disk);
    await states.set(LINE, STATE);
    disk.start();
    await states.set(LINE, STATE);
    const call = disk.calls.findIndex((line) => line.startsWith('replaceFile'));
    expect(call).toBeGreaterThan(0);
    disk.start([{ call, moment: 'before', act: { kind: 'stop' } }]);
    await expect(states.set(LINE, { ...STATE, id: 'b2' })).rejects.toThrow();
    disk.start();
    expect(await storesOver(disk).states.get(LINE)).toMatchObject({ value: { id: 'b1' } });
  });

  it('is refused past the 200th, and one that is there can still be set anew', async () => {
    const held = Array.from({ length: MAX_STATES }, (_, at) => `${DIR}\\l${String(at)}.state`);
    const disk = new MemoryDisk(Object.fromEntries(held.map((path) => [path, '{}'])));
    const { states } = storesOver(disk);
    expect(MAX_STATES).toBe(200);
    expect(await states.set(LINE, STATE)).toMatchObject({ ok: false, error: { code: 'too-many' } });
    expect(disk.paths()).toHaveLength(200);
    expect(await states.set('l7', STATE)).toEqual({ ok: true, value: true });
  });
});
