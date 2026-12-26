// @layer unit. S43 R29b, AC61: what the next start does with a replace that stopped, over a folder in memory; S46 D-S46-3: the
// copy naming another caller takes, and R7: the prune of its old copies.
import { describe, expect, it } from 'vitest';
import { COPIES, DATA, MemoryDisk, RECORDS, saverOver } from './disk.testkit.ts';
import { keepCopyIn, pruneCopiesIn } from './pending.ts';
import { sha256Of } from './records.ts';

const DIR = 'D:\\Builds';
const TARGET = `${DIR}\\orb.xml`;
const CAPTURED = `${TARGET}.ew-old`;
const COPY = `${COPIES}\\orb.20261214T052207Z.xml`;
const OLD = 'the old bytes';
const NEW = 'the new text';

const bytes = (text: string): Uint8Array => Buffer.from(text);
const REPLACING = {
  bytes: bytes(NEW),
  for: { buildId: 'b0123456789ab', ownerWords: 'да, замени' },
  seenHash: sha256Of(bytes(OLD)),
} as const;

// A replace that stops after the last call that fits the pattern.
const stoppedAfter = async (pattern: RegExp): Promise<MemoryDisk> => {
  const whole = new MemoryDisk({ [TARGET]: OLD });
  await saverOver(whole).replace(TARGET, REPLACING);
  const call = whole.calls.findLastIndex((line) => pattern.test(line));
  expect(call, String(pattern)).toBeGreaterThan(-1);
  const disk = new MemoryDisk({ [TARGET]: OLD });
  disk.start([{ call, moment: 'after', act: { kind: 'stop' } }]);
  await saverOver(disk).replace(TARGET, REPLACING);
  disk.start();
  return disk;
};
const CAPTURE = /^replaceFile orb\.xml$/u;
const LINK = /^linkNoReplace ew-/u;
const textsOf = (disk: MemoryDisk): readonly (string | null)[] =>
  [TARGET, CAPTURED, COPY].map((path) => disk.text(path));
const ENDED = { finished: [TARGET], waiting: [], broken: [] } as const;

describe('a crash between the capture and the link', () => {
  it('gives the old file back at the start', async () => {
    const disk = await stoppedAfter(CAPTURE);
    expect(textsOf(disk)).toEqual([null, OLD, null]);
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual([OLD, null, null]);
    expect(disk.paths().filter((path) => path.startsWith(RECORDS))).toEqual([]);
    expect(await saverOver(disk).finishPending()).toEqual({ ...ENDED, finished: [] });
  });

  it('keeps the captured bytes in the copies when the name is taken by then', async () => {
    const disk = await stoppedAfter(CAPTURE);
    disk.create(TARGET, 'what he saved since');
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual(['what he saved since', null, OLD]);
    const owner = await saverOver(disk).ownerOf(TARGET, bytes('what he saved since'));
    expect(owner).toBe('owner');
  });

  it('is finished by the next save of the file too', async () => {
    const disk = await stoppedAfter(CAPTURE);
    const outcome = await saverOver(disk).replace(TARGET, REPLACING);
    expect(outcome).toMatchObject({ kind: 'saved', copy: COPY, beside: null });
    expect(textsOf(disk)).toEqual([NEW, null, OLD]);
  });

  it('waits, and keeps its record, while the drive of the file is not there', async () => {
    const disk = await stoppedAfter(CAPTURE);
    disk.removeDir(DIR);
    disk.remove(CAPTURED);
    const { finished, waiting } = await saverOver(disk).finishPending();
    expect(finished).toEqual([]);
    expect(waiting).toEqual([{ path: TARGET, reason: 'the folder of this file is not there now' }]);
    disk.addDir(DIR);
    disk.create(CAPTURED, OLD);
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual([OLD, null, null]);
  });

  it('is finished from a record whose rename the power took with it', async () => {
    const disk = await stoppedAfter(CAPTURE);
    const record = disk.paths().find((path) => path.startsWith(RECORDS)) ?? '';
    disk.create(`${record}.tmp`, disk.text(record) ?? '');
    disk.remove(record);
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual([OLD, null, null]);
    expect(disk.paths().filter((path) => path.startsWith(RECORDS))).toEqual([]);
  });

  it('leaves everything in its place when the old file cannot be given back, and tries again', async () => {
    const disk = await stoppedAfter(CAPTURE);
    const finishing = await stoppedAfter(CAPTURE);
    await saverOver(finishing).finishPending();
    const call = finishing.calls.indexOf('linkNoReplace orb.xml.ew-old');
    disk.start([{ call, moment: 'before', act: { kind: 'fail', code: 'EIO' } }]);
    expect(await saverOver(disk).finishPending()).toMatchObject({
      waiting: [{ path: TARGET, reason: 'EIO' }],
    });
    expect(textsOf(disk)).toEqual([null, OLD, null]);
    disk.start();
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual([OLD, null, null]);
  });
});

describe('a crash between the link and the record', () => {
  it('keeps the new file, puts the old one into the copies and completes the record', async () => {
    const disk = await stoppedAfter(LINK);
    disk.remove(COPY);
    expect(textsOf(disk)).toEqual([NEW, OLD, null]);
    expect(await saverOver(disk).finishPending()).toEqual(ENDED);
    expect(textsOf(disk)).toEqual([NEW, null, OLD]);
    expect(await saverOver(disk).ownerOf(TARGET, bytes(NEW))).toBe('module');
  });
});

describe('a record that names a file it has no right to', () => {
  it('is broken, and nothing of it is renamed or removed', async () => {
    const disk = await stoppedAfter(CAPTURE);
    const record = disk.paths().find((path) => path.startsWith(RECORDS)) ?? '';
    const his = `${DIR}\\his.xml`;
    disk.create(his, 'his');
    const text = disk.text(record) ?? '';
    disk.create(record, text.replace('orb.xml.ew-old', 'his.xml'));
    const { broken, finished } = await saverOver(disk).finishPending();
    expect([broken.length, finished]).toEqual([1, []]);
    expect(disk.text(his)).toBe('his');
    expect(disk.text(CAPTURED)).toBe(OLD);
  });
});

describe('keepCopyIn (S46 D-S46-3)', () => {
  it('puts the bytes into copies as <name>.<UTC stamp>.xml, .2 when that name is taken, and leaves no temp file', async () => {
    const taken = `${COPIES}\\Settings.20261214T052207Z.xml`;
    const disk = new MemoryDisk({ [taken]: 'an older copy' });
    const deps = { files: disk.files, dataDir: DATA, clock: { nowMs: () => 1_797_225_727_000 } };

    const kept = await keepCopyIn(deps, 'C:\\pob2\\src\\Settings.xml', bytes('the settings'));

    expect(kept).toEqual({
      path: `${COPIES}\\Settings.20261214T052207Z.2.xml`,
      sha256: sha256Of(bytes('the settings')),
    });
    expect([disk.text(kept.path), disk.text(taken)]).toEqual(['the settings', 'an older copy']);
    expect(disk.paths().filter((p) => p.startsWith(COPIES))).toHaveLength(2);
  });
});

describe('pruneCopiesIn (S46 R7)', () => {
  const settingsCopy = (stamp: string): string => `${COPIES}\\Settings.${stamp}.xml`;
  const PASS = '<PathOfBuilding2><Accounts lastToken="a"/></PathOfBuilding2>';
  const isCopy = (b: Uint8Array): boolean => Buffer.from(b).toString().includes('<Accounts');
  // Written newest name first: the disk's write order is the reverse of the names' order.
  const OLDEST = settingsCopy('20261210T000000Z');
  const OLD = settingsCopy('20261211T000000Z');
  const SAME_SECOND = settingsCopy('20261212T000000Z');
  const SAME_SECOND_2 = settingsCopy('20261212T000000Z.2');
  const NEWEST = settingsCopy('20261213T000000Z');
  const BUILD_NAMED_SETTINGS = settingsCopy('20261101T000000Z');
  const OTHERS = [
    `${COPIES}\\orb.20261101T000000Z.xml`,
    BUILD_NAMED_SETTINGS,
    `${COPIES}\\notes.txt`,
    `${COPIES}\\Settings.xml.bak`,
    `${COPIES}\\Settings.2026.xml`,
    `${COPIES}\\Settings.20261101T000000Z.xml.tmp`,
  ];
  const diskOf = (copies: readonly string[]): MemoryDisk => {
    const disk = new MemoryDisk();
    disk.addDir(COPIES);
    for (const path of copies) {
      disk.create(path, PASS);
    }
    for (const path of OTHERS) {
      disk.create(path, '<PathOfBuilding><Build/></PathOfBuilding>');
    }
    return disk;
  };
  const askOf = (spare: string, o: { signal?: AbortSignal; maxBytes?: number } = {}) => ({
    target: 'C:\\pob2\\src\\Settings.xml',
    spare,
    keep: 3,
    isCopy,
    maxBytes: o.maxBytes ?? 1_048_576,
    signal: o.signal ?? new AbortController().signal,
  });
  const prune = async (disk: MemoryDisk, spare: string) =>
    await pruneCopiesIn({ files: disk.files, dataDir: DATA }, askOf(spare));
  const ALL = [NEWEST, SAME_SECOND_2, SAME_SECOND, OLD, OLDEST] as const;

  // The disk's write order (its stamps) is the reverse of the names': an order by stamps would remove the newest names.
  it('removes the Settings copies older than the newest three by the stamp and counter in their names, and nothing else', async () => {
    const disk = diskOf(ALL);

    const pruned = await prune(disk, NEWEST);

    expect(pruned).toEqual({ removed: [OLD, OLDEST], failed: [] });
    expect(new Set(disk.paths())).toEqual(new Set([NEWEST, SAME_SECOND_2, SAME_SECOND, ...OTHERS]));
  });

  it('a copy over the size limit is not read, not counted and not removed', async () => {
    const disk = diskOf(ALL);
    disk.create(OLD, `${PASS}${' '.repeat(200)}`);

    const pruned = await pruneCopiesIn(
      { files: disk.files, dataDir: DATA },
      askOf(NEWEST, { maxBytes: 100 }),
    );

    expect(pruned).toEqual({ removed: [OLDEST], failed: [] });
    expect(disk.calls).not.toContain('readBytes Settings.20261211T000000Z.xml');
    expect(disk.text(OLD)).not.toBeNull();
  });

  it('a folder read that hangs is given up when the signal ends: nothing removed, the folder named in failed', async () => {
    const disk = diskOf(ALL);
    const files = {
      ...disk.files,
      listNames: async () => await new Promise<never>(() => undefined),
    };
    const deadline = new AbortController();

    const pruning = pruneCopiesIn(
      { files, dataDir: DATA },
      askOf(NEWEST, { signal: deadline.signal }),
    );
    deadline.abort();

    expect(await pruning).toEqual({ removed: [], failed: [{ path: COPIES, reason: 'aborted' }] });
    expect(disk.paths()).toHaveLength(ALL.length + OTHERS.length);
  });

  it('never removes the copy just written, though its name is the oldest', async () => {
    const disk = diskOf(ALL);

    const pruned = await prune(disk, OLDEST);

    expect(pruned.removed).toEqual([SAME_SECOND, OLD]);
    expect(disk.text(OLDEST)).toBe(PASS);
  });

  it('removes nothing while three or fewer Settings copies stand', async () => {
    const disk = diskOf([NEWEST, SAME_SECOND_2, SAME_SECOND]);

    expect(await prune(disk, NEWEST)).toEqual({ removed: [], failed: [] });
    expect(disk.calls.some((call) => call.startsWith('removeFile'))).toBe(false);
  });

  it('a copy that cannot be removed is named in failed, the others still go, and nothing throws', async () => {
    const disk = diskOf(ALL);
    const removing = disk.files.removeFile;
    const files = {
      ...disk.files,
      removeFile: async (path: string) => {
        if (path === OLD) {
          throw Object.assign(new Error('EPERM: planted'), { code: 'EPERM' });
        }
        await removing(path);
      },
    };

    const pruned = await pruneCopiesIn({ files, dataDir: DATA }, askOf(NEWEST));

    expect(pruned).toEqual({ removed: [OLDEST], failed: [{ path: OLD, reason: 'EPERM' }] });
    expect(disk.text(OLD)).toBe(PASS);
  });

  it('a folder that cannot be listed is named in failed and nothing throws', async () => {
    const disk = diskOf(ALL);
    const files = {
      ...disk.files,
      listNames: async () => {
        await Promise.resolve();
        throw Object.assign(new Error('EACCES: planted'), { code: 'EACCES' });
      },
    };

    expect(await pruneCopiesIn({ files, dataDir: DATA }, askOf(NEWEST))).toEqual({
      removed: [],
      failed: [{ path: COPIES, reason: 'EACCES' }],
    });
  });
});
