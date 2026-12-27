// @layer unit. The lines folder over files in memory.
import { win32 } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createChains } from '../files/chains.ts';
import { MemoryDisk } from '../save/disk.testkit.ts';
import type { JoinedBy } from './earlier.ts';
import { createLineStore, type LineBuild, type LineStore, MAX_LINES } from './line-store.ts';

const DIR = 'C:\\data\\pob\\lines';
const HASH = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';
const FILE = 'D:\\Builds\\orb.xml';

type Clock = { ms: number };
// As a new start of the daemon has it: nothing of the last one but the disk.
const storeOver = (disk: MemoryDisk, clock: Clock = { ms: 1000 }): LineStore =>
  createLineStore({
    files: { ...disk.files, writeBytes: disk.files.writeFlushed },
    dir: DIR,
    clock: { nowMs: () => clock.ms },
    inTurn: createChains().inTurn,
  });

const xmlOf = (name: string, hash = ''): string =>
  `<PathOfBuilding2><Build name="${name}"/><Import lastCharacterHash="${hash}"/></PathOfBuilding2>`;
const build = (name: string, more: Partial<LineBuild> = {}): LineBuild => ({
  ...{ id: `b-${name}`, game: 'poe2', label: `the ${name}`, xml: xmlOf(name), file: null },
  ...more,
});
const his = (name: string): LineBuild => build(name, { xml: xmlOf(name, HASH) });
const guideOf = (name: string) =>
  ({ id: `b-${name}`, label: `the ${name}`, stage: 'Endgame', xml: xmlOf(name) }) as const;
const lineOf = async (
  store: LineStore,
  ...join: readonly [LineBuild, JoinedBy | 'what-if', string?]
): Promise<string> => {
  const [one, how, from] = join;
  const joined = await (from === undefined ? store.join(one, how) : store.join(one, how, from));
  expect(joined.ok).toBe(true);
  return joined.ok ? joined.value : '';
};
const earlierId = async (store: LineStore, line: string): Promise<string | null> => {
  const earlier = await store.earlier(line);
  return earlier.kind === 'held' ? earlier.value.id : null;
};
const textsOf = (disk: MemoryDisk): Readonly<Record<string, string | null>> =>
  Object.fromEntries(disk.paths().map((path) => [win32.basename(path), disk.text(path)]));

describe('a line', () => {
  it('holds the earlier state and the guide themselves, over a restart too', async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const line = await lineOf(store, his('saved'), 'file');
    expect(await lineOf(store, his('fresh'), 'import')).toBe(line);
    expect(await store.setGuide(line, guideOf('guide'))).toEqual({ ok: true, value: true });
    expect(disk.paths()).toEqual([`${DIR}\\${line}.json`]);
    for (const one of [store, storeOver(disk)]) {
      expect(await one.lineOf('b-fresh')).toBe(line);
      expect(await one.earlier(line)).toEqual({
        kind: 'held',
        value: {
          ...{ id: 'b-saved', label: 'the saved', how: 'file', atMs: 1000 },
          xml: his('saved').xml,
        },
      });
      expect(await one.guide(line)).toEqual({
        kind: 'held',
        value: { ...guideOf('guide'), atMs: 1000 },
      });
      const bytes = Buffer.byteLength(disk.text(`${DIR}\\${line}.json`) ?? '');
      expect(await one.counts()).toEqual({ files: 1, bytes });
    }
    await store.clearGuide(line);
    expect(await storeOver(disk).guide(line)).toEqual({ kind: 'none' });
    expect(await earlierId(storeOver(disk), line)).toBe('b-saved');
  });

  it('keeps a change, a carry and a saved copy with the build they were asked for', async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const line = await lineOf(store, build('a', { file: FILE }), 'file');
    expect(await lineOf(store, build('changed'), 'change', 'b-a')).toBe(line);
    expect(await lineOf(store, build('carried'), 'carry', 'b-changed')).toBe(line);
    expect(await lineOf(store, build('carried'), 'save', 'b-carried')).toBe(line);
    expect(await earlierId(store, line)).toBe('b-carried');
    const unknown = await lineOf(store, build('x'), 'change', 'b-nobody');
    expect(await lineOf(store, build('y'), 'change', 'b-nobody')).toBe(unknown);
    expect(unknown).not.toBe(line);
  });

  it('of a code, a link or a ladder build has a file only with a guide or a second build', async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const lines = [
      await lineOf(store, build('code'), 'code'),
      await lineOf(store, build('link'), 'link'),
      await lineOf(store, build('ladder'), 'ladder'),
    ];
    await lineOf(store, build('code'), 'code');
    expect(disk.paths()).toEqual([]);
    expect(await store.lineOf('b-link')).toBe(lines[1]);
    await store.setGuide(lines[0] ?? '', guideOf('guide'));
    await lineOf(store, build('mine'), 'change', 'b-link');
    expect(disk.paths()).toEqual([
      `${DIR}\\${lines[0] ?? ''}.json`,
      `${DIR}\\${lines[1] ?? ''}.json`,
    ]);
    expect(await storeOver(disk).lineOf('b-link')).toBe(lines[1]);
  });

  it('takes a proposal as its earlier state only once a command named it', async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const line = await lineOf(store, his('saved'), 'file');
    await lineOf(store, his('fresh'), 'import');
    await lineOf(store, his('proposal'), 'proposal', 'b-fresh');
    expect(await earlierId(store, line)).toBe('b-saved');
    await store.named(his('fresh'));
    expect(await earlierId(storeOver(disk), line)).toBe('b-saved');
    expect(await store.named(his('proposal'))).toBe(line);
    const after = storeOver(disk);
    expect(await after.earlier(line)).toMatchObject({
      value: { id: 'b-proposal', how: 'proposal', xml: his('proposal').xml },
    });
    // The same import once more gives the same proposal: it stays taken.
    await lineOf(after, his('proposal'), 'proposal', 'b-fresh');
    expect(await earlierId(after, line)).toBe('b-proposal');
    expect(await after.named(build('in no line'))).toBeNull();
  });

  it('keeps its earlier state when an item is tried on a bare import, and on a what-if of one', async () => {
    const store = storeOver(new MemoryDisk());
    const line = await lineOf(store, his('chosen'), 'file');
    await lineOf(store, his('bare'), 'import');
    await lineOf(store, build('amulet'), 'what-if', 'b-bare');
    await lineOf(store, build('ring'), 'what-if', 'b-amulet');
    expect(await store.lineOf('b-ring')).toBe(line);
    expect(await earlierId(store, line)).toBe('b-chosen');
    // One made of a build with a state has that state too.
    await lineOf(store, build('worn'), 'what-if', 'b-chosen');
    expect(await earlierId(store, line)).toBe('b-worn');
    await lineOf(store, build('uber'), 'change', 'b-ring');
    await lineOf(store, build('uber with a ring'), 'what-if', 'b-uber');
    expect(await earlierId(store, line)).toBe('b-uber with a ring');
  });

  it('knows what joined last when the clock was set back, over a restart too', async () => {
    const disk = new MemoryDisk();
    const clock = { ms: 5_000_000 };
    const line = await lineOf(storeOver(disk, clock), his('first'), 'file');
    clock.ms = 1000;
    const store = storeOver(disk, clock);
    await lineOf(store, his('second'), 'file');
    expect(await store.earlier(line)).toMatchObject({ value: { id: 'b-second', atMs: 1000 } });
    const other = await lineOf(store, build('second', { file: FILE }), 'file');
    expect(await storeOver(disk, clock).lineOf('b-second')).toBe(other);
  });
});

describe('a crash', () => {
  it('between the temp file and the rename leaves the line as it was', async () => {
    const disk = new MemoryDisk();
    const line = await lineOf(storeOver(disk), his('first'), 'file');
    const before = textsOf(disk);
    const whole = new MemoryDisk();
    await lineOf(storeOver(whole), his('first'), 'file');
    whole.start();
    await lineOf(storeOver(whole), his('second'), 'file');
    const count = whole.calls.length;
    const renaming = whole.calls.findIndex((call) => call.startsWith('replaceFile'));
    expect(renaming).toBeGreaterThan(0);
    for (let call = 0; call < count; call += 1) {
      for (const moment of ['before', 'half'] as const) {
        const isWrite = whole.calls[call]?.startsWith('writeFlushed') === true;
        const stopped = new MemoryDisk();
        await lineOf(storeOver(stopped), his('first'), 'file');
        stopped.start([{ call, moment, act: { kind: 'stop' } }]);
        const done = await Promise.allSettled([storeOver(stopped).join(his('second'), 'file')]);
        const isLate = call > renaming || (moment === 'half' && !isWrite);
        stopped.start();
        const after = storeOver(stopped);
        const name = `${moment} ${whole.calls[call] ?? ''}`;
        expect(await earlierId(after, line), name).toBe(isLate ? 'b-second' : 'b-first');
        expect(done[0].status, name).toBe(isLate ? 'fulfilled' : 'rejected');
        expect(Object.keys(textsOf(stopped)), name).toEqual(Object.keys(before));
      }
    }
  });
});

describe('a broken line file', () => {
  it('is named, its guide is called broken and its bytes stay', async () => {
    const good = new MemoryDisk();
    const line = await lineOf(storeOver(good), his('saved'), 'file');
    const other = await lineOf(storeOver(good), build('other', { file: FILE }), 'file');
    const whole = good.text(`${DIR}\\${line}.json`) ?? '';
    const disk = new MemoryDisk({
      [`${DIR}\\${line}.json`]: whole.slice(0, 60),
      [`${DIR}\\${other}.json`]: good.text(`${DIR}\\${other}.json`) ?? '',
      [`${DIR}\\l000000000000.json`]: whole,
    });
    const planted = textsOf(disk);
    const store = storeOver(disk);
    const broken = { file: `${line}.json`, reason: 'it holds no line' };
    expect(await store.broken()).toEqual([
      broken,
      { file: 'l000000000000.json', reason: 'it holds the line of another file name' },
    ]);
    expect(await store.guide(line)).toEqual({ kind: 'broken', ...broken });
    expect(await store.earlier(line)).toEqual({ kind: 'broken', ...broken });
    expect(await earlierId(store, other)).toBe('b-other');
    expect(await lineOf(store, his('again'), 'file')).toBe(line);
    await store.clearGuide(line);
    expect(textsOf(disk)).toEqual(planted);
    expect(await store.counts()).toMatchObject({ files: 1 });
    // Only a new guide writes the file anew.
    await store.setGuide(line, guideOf('guide'));
    expect(await storeOver(disk).guide(line)).toMatchObject({ value: { id: 'b-guide' } });
    expect(await store.broken()).not.toContainEqual(broken);
  });

  it('is not one that cannot be read now: the call fails by name and the file stays', async () => {
    const disk = new MemoryDisk();
    const line = await lineOf(storeOver(disk), his('saved'), 'file');
    const before = textsOf(disk);
    const store = storeOver(disk);
    await store.counts();
    const busy = { moment: 'before', act: { kind: 'fail', code: 'EBUSY' } } as const;
    for (const work of [
      async () => store.join(his('again'), 'file'),
      async () => store.setGuide(line, guideOf('guide')),
    ]) {
      disk.start([{ call: 0, ...busy }]);
      await expect(work()).rejects.toThrow(`the file of the line ${line} cannot be read: EBUSY`);
    }
    disk.start([{ call: 0, ...busy }]);
    expect(await store.guide(line)).toMatchObject({ kind: 'unreadable', reason: 'EBUSY' });
    disk.start();
    expect(textsOf(disk)).toEqual(before);
    expect(await store.broken()).toEqual([{ file: `${line}.json`, reason: 'EBUSY' }]);
    expect(await store.guide(line)).toEqual({ kind: 'none' });
    expect(await store.broken()).toEqual([]);
  });
});

describe('one build in two lines', () => {
  it("keeps each line's own guide and earlier state", async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const same = build('same');
    const byFile = await lineOf(store, build('old file', { file: FILE }), 'file');
    await lineOf(store, { ...same, file: FILE }, 'change', 'b-old file');
    const byHash = await lineOf(store, his('saved'), 'file');
    await lineOf(store, { ...same, xml: xmlOf('same', HASH) }, 'import');
    expect(byFile).not.toBe(byHash);
    await store.setGuide(byFile, guideOf('one'));
    await store.setGuide(byHash, guideOf('two'));
    for (const one of [store, storeOver(disk)]) {
      expect(await one.guide(byFile)).toMatchObject({ value: { id: 'b-one' } });
      expect(await one.guide(byHash)).toMatchObject({ value: { id: 'b-two' } });
      expect(await earlierId(one, byFile)).toBe('b-same');
      expect(await earlierId(one, byHash)).toBe('b-saved');
      expect(await one.lineOf('b-same')).toBe(byHash);
    }
    await lineOf(store, { ...same, file: FILE }, 'file');
    expect(await storeOver(disk).lineOf('b-same')).toBe(byFile);
  });
});

describe('two changes at once', () => {
  it('are both in the file', async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    const line = await lineOf(store, his('base'), 'file');
    await Promise.all([
      store.join(build('one'), 'change', 'b-base'),
      store.setGuide(line, guideOf('guide')),
      store.join(build('two'), 'change', 'b-base'),
      store.named(his('base')),
    ]);
    const after = storeOver(disk);
    expect(await after.lineOf('b-one')).toBe(line);
    expect(await after.lineOf('b-two')).toBe(line);
    expect(await earlierId(after, line)).toBe('b-two');
    expect(await after.guide(line)).toMatchObject({ value: { id: 'b-guide' } });
    expect(disk.paths()).toHaveLength(1);
  });
});

describe('the 201st line', () => {
  const name = (count: number): string => `D:\\Builds\\${String(count)}.xml`;
  let full: Readonly<Record<string, string>> = {};

  beforeAll(async () => {
    const disk = new MemoryDisk();
    const store = storeOver(disk);
    for (let count = 1; count <= MAX_LINES; count += 1) {
      await lineOf(store, build(String(count), { file: name(count) }), 'file');
    }
    full = Object.fromEntries(disk.paths().map((path) => [path, disk.text(path) ?? '']));
  });

  it('removes the longest unused without a guide, else is refused', async () => {
    const disk = new MemoryDisk(full);
    const store = storeOver(disk);
    expect(MAX_LINES).toBe(200);
    const first = (await store.lineOf('b-1')) ?? '';
    await store.setGuide(first, guideOf('guide'));
    await store.named(build('2'));
    await lineOf(store, build('new', { file: name(201) }), 'file');
    expect(disk.paths()).toHaveLength(200);
    expect(await store.lineOf('b-3')).toBeNull();
    for (const kept of ['b-1', 'b-2', 'b-4', 'b-new']) {
      expect(await store.lineOf(kept), kept).not.toBeNull();
    }

    for (const count of [2, 'new', ...Array.from({ length: 197 }, (_, index) => index + 4)]) {
      const line = (await store.lineOf(`b-${String(count)}`)) ?? '';
      expect(await store.setGuide(line, guideOf('guide'))).toMatchObject({ ok: true });
    }
    const before = textsOf(disk);
    const refused = await store.join(build('more', { file: name(202) }), 'file');
    expect(refused).toMatchObject({ ok: false, error: { code: 'too-many' } });
    expect(refused.ok ? '' : refused.error.message).toContain(`${first} (the 1) with the guide`);
    const loose = await lineOf(store, build('a code'), 'code');
    expect(await store.setGuide(loose, guideOf('guide'))).toMatchObject({ ok: false });
    expect(textsOf(disk)).toEqual(before);
    expect(await lineOf(store, build('changed'), 'change', 'b-1')).toBe(first);
  });

  it('is written before the old one goes, and one that does not go is named', async () => {
    const disk = new MemoryDisk(full);
    const store = storeOver(disk);
    const first = (await store.lineOf('b-1')) ?? '';
    disk.start();
    const whole = new MemoryDisk(full);
    const other = storeOver(whole);
    await other.counts();
    whole.start();
    await lineOf(other, build('new', { file: name(201) }), 'file');
    const call = whole.calls.findIndex((line) => line.startsWith('removeFile'));
    expect(whole.calls.slice(call - 1)).toEqual([
      expect.stringMatching(/^replaceFile /u),
      `removeFile ${first}.json`,
    ]);
    disk.start([{ call, moment: 'before', act: { kind: 'fail', code: 'EBUSY' } }]);
    await lineOf(store, build('new', { file: name(201) }), 'file');
    expect(await store.broken()).toEqual([
      { file: `${first}.json`, reason: 'it cannot be removed: EBUSY' },
    ]);
    disk.start();
    await lineOf(store, build('newer', { file: name(202) }), 'file');
    expect(disk.paths()).toHaveLength(200);
    expect(await store.broken()).toEqual([]);
  });
});
