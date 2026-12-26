// @layer unit. S43 R27, R29 to R30, AC36, AC41: a new file and a replace over a folder in memory, each step failing and another program writing. The whole sweep over every call is replace.model.test.ts.
import { parseJson } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  COPIES,
  DATA,
  MemoryDisk,
  type Moment,
  type Planted,
  RECORDS,
  saverOver,
} from './disk.testkit.ts';
import { sha256Of } from './records.ts';
import type { ReplacingText, SaveOutcome } from './replace.ts';

const DIR = 'D:\\Builds';
const TARGET = `${DIR}\\Зимний орб.xml`;
const CAPTURED = `${TARGET}.ew-old`;
const COPY = `${COPIES}\\Зимний орб.20261214T052207Z.xml`;
const OLD = '<PathOfBuilding>the old one</PathOfBuilding>';
const NEW = '<PathOfBuilding>the new one</PathOfBuilding>';
const THEIRS = '<PathOfBuilding>what he saved meanwhile</PathOfBuilding>';
const FOR = { buildId: 'b0123456789ab', ownerWords: 'замени его' } as const;

const bytes = (text: string): Uint8Array => Buffer.from(text);
const replacing = (text = NEW, seen = OLD): ReplacingText => ({
  bytes: bytes(text),
  for: FOR,
  seenHash: sha256Of(bytes(seen)),
});
const xmlTexts = (disk: MemoryDisk): readonly (string | null)[] =>
  disk
    .paths()
    .filter((path) => path.endsWith('.xml'))
    .map((path) => disk.text(path));

// The calls of a whole replace, so that a case can name its step.
const callsOfReplace = async (): Promise<readonly string[]> => {
  const disk = new MemoryDisk({ [TARGET]: OLD });
  await saverOver(disk).replace(TARGET, replacing());
  return [...disk.calls];
};
const callOf = (calls: readonly string[], pattern: RegExp, from = 0): number => {
  const call = calls.findIndex((line, index) => index >= from && pattern.test(line));
  expect(call, String(pattern)).toBeGreaterThan(-1);
  return call;
};

describe('a replace', () => {
  it('gives the new file the name, keeps a copy of the old one and nothing else', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const saver = saverOver(disk);
    const outcome = await saver.replace(TARGET, replacing());
    expect(outcome).toEqual({ kind: 'saved', unfinished: null, copy: COPY, beside: null });
    expect(disk.text(TARGET)).toBe(NEW);
    expect(disk.text(COPY)).toBe(OLD);
    const [record = '', ...more] = disk.paths().filter((path) => ![TARGET, COPY].includes(path));
    expect(more).toEqual([]);
    expect(record).toMatch(/^C:\\data\\pob\\saves\\[0-9a-f]{64}\.json$/u);
    const { modifiedAtMs } = await disk.files.fileStamp(TARGET);
    const written = { ...FOR, sha256: sha256Of(bytes(NEW)), sizeBytes: NEW.length, modifiedAtMs };
    expect(parseJson(disk.text(record) ?? '', z.unknown(), 'record')).toEqual({
      ok: true,
      value: { path: TARGET, saved: written, pending: null },
    });
    expect(await saver.ownerOf(TARGET.toUpperCase(), bytes(NEW))).toBe('module');
    expect(await saver.ownerOf(TARGET, bytes(OLD))).toBe('owner');
  });

  it('writes nothing for bytes the file has already', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    expect(await saverOver(disk).replace(TARGET, replacing(OLD))).toEqual({ kind: 'same' });
    expect(disk.paths()).toEqual([TARGET]);
    expect(disk.calls.filter((call) => !/^(?:kind|readBytes) /u.test(call))).toEqual([]);
  });

  it('never writes over a captured file or a copy that is there already', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD, [CAPTURED]: 'mine', [COPY]: 'earlier' });
    const second = COPY.replace('.xml', '.2.xml');
    expect(await saverOver(disk).replace(TARGET, replacing())).toMatchObject({ copy: second });
    expect([CAPTURED, COPY, second].map((path) => disk.text(path))).toEqual([
      'mine',
      'earlier',
      OLD,
    ]);
  });

  it('refuses a text over 10 MB', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const text = { ...replacing(), bytes: new Uint8Array(10_485_761) };
    for (const outcome of [
      await saverOver(disk).replace(TARGET, text),
      await saverOver(disk).putNew(`${DIR}\\new.xml`, text),
    ]) {
      expect(outcome).toMatchObject({ kind: 'failed', step: 'the size' });
    }
    expect(disk.paths()).toEqual([TARGET]);
  });

  it('takes its turn: of two at once the second finds the file of the first', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const saver = saverOver(disk);
    const outcomes = await Promise.all([
      saver.replace(TARGET, replacing()),
      saver.replace(TARGET.toLowerCase(), replacing(THEIRS)),
    ]);
    expect(outcomes.map(({ kind }) => kind)).toEqual(['saved', 'changed']);
    expect(disk.text(TARGET)).toBe(NEW);
  });

  it('waits for a program that holds the file three times, 50 ms apart, and then has changed nothing', async () => {
    const capture = callOf(await callsOfReplace(), /^replaceFile Зимний орб\.xml$/u);
    const runs = async (times: number): Promise<readonly [SaveOutcome, MemoryDisk, number[]]> => {
      const disk = new MemoryDisk({ [TARGET]: OLD });
      const waits: number[] = [];
      disk.start([
        { call: capture, moment: 'before', act: { kind: 'fail', code: 'EBUSY' }, times },
      ]);
      return [await saverOver(disk, waits).replace(TARGET, replacing()), disk, waits];
    };
    const [late, , lateWaits] = await runs(3);
    expect([late.kind, lateWaits]).toEqual(['saved', [50, 50, 50]]);
    const [never, disk] = await runs(4);
    expect(never).toEqual({
      ...{ kind: 'failed', step: 'the capture', reason: 'EBUSY' },
      ...{ copy: null, beside: null },
    });
    expect(disk.paths()).toEqual([TARGET]);
    expect(disk.text(TARGET)).toBe(OLD);
  });
});

describe('a step that fails', () => {
  // The step, the disk call that fails, and where the old bytes are after it. A `half` write leaves half of its text.
  const CASES: readonly (readonly [string, RegExp, Moment, object])[] = [
    ['the old file', /^readBytes Зимний орб\.xml$/u, 'before', { copy: null }],
    ['the temp file', /^writeFlushed ew-/u, 'half', { copy: null }],
    ['a link in the folder', /^linkNoReplace ew-/u, 'before', { copy: null }],
    ['the record', /^writeFlushed \w+\.json\.tmp$/u, 'half', { copy: null }],
    ['the record', /^replaceFile \w+\.json\.tmp$/u, 'before', { copy: null }],
    ['the capture', /^replaceFile Зимний орб\.xml$/u, 'before', { copy: null }],
    ['the captured file', /^readBytes Зимний орб\.xml\.ew-old$/u, 'before', { copy: null }],
  ] as const;

  const failing = async (planted: Planted): Promise<readonly [SaveOutcome, MemoryDisk]> => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    disk.start([planted]);
    const outcome = await saverOver(disk).replace(TARGET, replacing());
    for (const text of xmlTexts(disk)) {
      expect([OLD, NEW]).toContain(text);
    }
    return [outcome, disk];
  };
  const full = { kind: 'fail', code: 'ENOSPC' } as const;

  it('leaves the old bytes, one case a step, and no half .xml', async () => {
    const calls = await callsOfReplace();
    for (const [step, pattern, moment, where] of CASES) {
      const call = callOf(calls, pattern);
      const [outcome, disk] = await failing({ call, moment, act: full });
      const name = `${step}, ${calls[call] ?? ''}`;
      expect(outcome, name).toMatchObject({ kind: 'failed', step, reason: 'ENOSPC', ...where });
      expect(disk.text(TARGET), name).toBe(OLD);
      expect(disk.text(CAPTURED), name).toBeNull();
    }
    const capture = callOf(calls, /^replaceFile Зимний орб\.xml$/u);
    const copying = callOf(calls, /^writeFlushed ew-/u, capture);
    const [noCopy, afterCopy] = await failing({ call: copying, moment: 'half', act: full });
    expect(noCopy).toMatchObject({ kind: 'failed', step: 'the copy', copy: null, beside: null });
    expect(afterCopy.paths()).toEqual([TARGET]);
    expect(afterCopy.text(TARGET)).toBe(OLD);
    const naming = callOf(
      calls,
      /^linkNoReplace ew-/u,
      callOf(calls, /^linkNoReplace/u, copying) + 1,
    );
    const [noName, afterName] = await failing({ call: naming, moment: 'before', act: full });
    expect(noName).toMatchObject({ kind: 'failed', step: 'the name', copy: COPY, beside: null });
    expect([TARGET, COPY, CAPTURED].map((path) => afterName.text(path))).toEqual([OLD, OLD, null]);
  });

  it('names the captured file when it cannot get its name back either', async () => {
    const calls = await callsOfReplace();
    const reading = callOf(calls, /^readBytes Зимний орб\.xml\.ew-old$/u);
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const broken = { moment: 'before', act: { kind: 'fail', code: 'EIO' } } as const;
    // After the failed read comes the look whether the captured file is there, then the link back.
    disk.start([
      { call: reading, ...broken },
      { call: reading + 2, ...broken },
    ]);
    const outcome = await saverOver(disk).replace(TARGET, replacing());
    expect(disk.calls[reading + 2]).toBe('linkNoReplace Зимний орб.xml.ew-old');
    expect(outcome).toMatchObject({ step: 'the captured file', copy: null, beside: CAPTURED });
    expect([TARGET, CAPTURED].map((path) => disk.text(path))).toEqual([null, OLD]);
    disk.start();
    // The next save of this file finishes the earlier one first, without a new start.
    const next = await saverOver(disk).putNew(TARGET, replacing());
    expect(next).toEqual({ kind: 'exists' });
    expect([TARGET, CAPTURED].map((path) => disk.text(path))).toEqual([OLD, null]);
  });

  it('answers a save whose end failed as saved, with what is left', async () => {
    const calls = await callsOfReplace();
    const dropping = callOf(calls, /^removeFile Зимний орб\.xml\.ew-old$/u);
    const [outcome, disk] = await failing({ call: dropping, moment: 'before', act: full });
    expect(outcome).toEqual({
      ...{ kind: 'saved', unfinished: 'the old file stays beside the name: ENOSPC' },
      ...{ copy: COPY, beside: CAPTURED },
    });
    expect(disk.text(TARGET)).toBe(NEW);
  });
});

describe("another program's write", () => {
  const saved = async (): Promise<MemoryDisk> => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    await saverOver(disk).replace(TARGET, replacing());
    return disk;
  };

  it("makes the file the user's and is never lost", async () => {
    const disk = await saved();
    disk.writeInto(TARGET, THEIRS);
    expect(await saverOver(disk).ownerOf(TARGET, bytes(THEIRS))).toBe('owner');

    const calls = await callsOfReplace();
    const capture = callOf(calls, /^replaceFile Зимний орб\.xml$/u);
    const naming = calls.findLastIndex((call) => call.startsWith('linkNoReplace ew-'));
    const writing = (call: number, moment: Moment, copy: string | null) =>
      ({ call, moment, copy }) as const;
    const { changed } = {
      changed: [
        writing(0, 'before', null),
        writing(capture, 'before', null),
        writing(capture, 'after', null),
        writing(naming, 'before', COPY),
      ],
    } as const;
    for (const { call, moment, copy } of changed) {
      const meanwhile = new MemoryDisk({ [TARGET]: OLD });
      const run = (): void => {
        meanwhile.writeInto(TARGET, THEIRS);
      };
      meanwhile.start([{ call, moment, act: { kind: 'other', run } }]);
      const outcome = await saverOver(meanwhile).replace(TARGET, replacing());
      const name = `${moment} ${calls[call] ?? ''}`;
      const kept = moment === 'after' ? COPY : copy;
      expect(outcome, name).toEqual({ kind: 'changed', copy: kept, beside: null });
      expect(meanwhile.text(TARGET), name).toBe(THEIRS);
      expect(meanwhile.text(COPY), name).toBe(kept === null ? null : OLD);
      expect(meanwhile.text(CAPTURED), name).toBeNull();
    }
  });

  it('is in no build record when the record is broken: the file is the user’s', async () => {
    const disk = await saved();
    const record = disk.paths().find((path) => path.startsWith(RECORDS)) ?? '';
    disk.writeInto(record, '{"path":');
    expect(await saverOver(disk).ownerOf(TARGET, bytes(NEW))).toBe('owner');
    expect(await saverOver(disk).finishPending()).toMatchObject({
      broken: [{ file: record.slice(RECORDS.length + 1), reason: 'it holds no save record' }],
    });
    expect(disk.text(record)).toBe('{"path":');
  });
});

describe('a new file', () => {
  const NEW_FILE = `${DIR}\\Exile Workbench\\new.xml`;

  it("is whole under its name and the module's own, its folder made", async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const saver = saverOver(disk);
    expect(await saver.putNew(NEW_FILE, replacing())).toEqual({
      ...{ kind: 'saved', unfinished: null, copy: null, beside: null },
    });
    expect(disk.text(NEW_FILE)).toBe(NEW);
    expect(await saver.ownerOf(NEW_FILE, bytes(NEW))).toBe('module');
    expect(disk.paths().filter((path) => !path.startsWith(DATA))).toEqual([TARGET, NEW_FILE]);
  });

  it('takes no name that another program took', async () => {
    const disk = new MemoryDisk({ [NEW_FILE]: THEIRS });
    expect(await saverOver(disk).putNew(NEW_FILE.toUpperCase(), replacing())).toEqual({
      kind: 'exists',
    });
    expect(disk.paths()).toEqual([NEW_FILE]);
    expect(disk.text(NEW_FILE)).toBe(THEIRS);
  });

  it('takes away what an earlier stop left in the folder, and nothing else', async () => {
    const left = `${DIR}\\ew-00000000-0000-4000-8000-000000000000.tmp`;
    const his = `${DIR}\\ew-notes.tmp`;
    const disk = new MemoryDisk({ [left]: NEW.slice(0, 9), [his]: 'his' });
    await saverOver(disk).putNew(`${DIR}\\new.xml`, replacing());
    expect(disk.text(left)).toBeNull();
    expect(disk.text(his)).toBe('his');
  });

  it('leaves the temp file of another program for an hour', async () => {
    const [young, old] = ['1', '2'].map((digit) => `${DIR}\\ew-${digit.repeat(36)}.tmp`);
    const disk = new MemoryDisk({ [young ?? '']: NEW, [old ?? '']: NEW });
    const nowMs = 100 * 3_600_000;
    const { fileStamp } = disk.files;
    const files = {
      ...disk.files,
      fileStamp: async (path: string) => ({
        ...(await fileStamp(path)),
        modifiedAtMs: nowMs - (path === old ? 3_600_001 : 3_600_000),
      }),
    };
    await saverOver({ files }, [], nowMs).putNew(`${DIR}\\new.xml`, replacing());
    expect([disk.text(young ?? ''), disk.text(old ?? '')]).toEqual([NEW, null]);
  });

  it('leaves the temp file of another save that runs in the folder', async () => {
    const disk = new MemoryDisk({ [TARGET]: OLD });
    const saver = saverOver(disk);
    const names = ['one', 'two', 'three'].map((name) => `${DIR}\\${name}.xml`);
    const outcomes = await Promise.all(names.map(async (name) => saver.putNew(name, replacing())));
    expect(outcomes.map(({ kind }) => kind)).toEqual(['saved', 'saved', 'saved']);
  });
});
