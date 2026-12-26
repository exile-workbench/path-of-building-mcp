// @layer unit. S40 R9, R9a, R9b, R12, AC4, AC5, AC41, AC44: what is refused before PoB sees a build, a file by its path before any disk call, and whether the file changed since.
import { deflateSync, inflateSync } from 'node:zlib';
import { readFixture } from '@exile-workbench/config/testing';
import type { Result } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { Refusal } from '../answers/answer.ts';
import { buildId } from './build-id.ts';
import {
  MAX_BUILD_BYTES,
  opens,
  readBuild,
  readBuildFile,
  sourceState,
  type BuildFileReader,
  type ServedVersions,
} from './read-build.ts';

const VERSIONS: ServedVersions = {
  poe1: {
    game: 'poe1',
    pobVersion: '2.69.1',
    commit: 'a',
    targetVersion: '3_0',
    treeVersions: ['3_24', '3_25'],
  },
  poe2: {
    game: 'poe2',
    pobVersion: '0.25.0',
    commit: 'b',
    targetVersion: '0_1',
    treeVersions: ['0_5', '1_0'],
  },
} as const;

const POE1 = `<PathOfBuilding><Build targetVersion="3_0"/><Tree><Spec treeVersion="3_25"/></Tree></PathOfBuilding>`;
const POE2 = `<PathOfBuilding2><Build targetVersion="0_1"/><Tree><Spec treeVersion="1_0"/></Tree></PathOfBuilding2>`;
const codeOf = (text: string | Uint8Array): string => deflateSync(text).toString('base64url');
const read = (text: string, kind: 'xml' | 'code' = 'xml'): ReturnType<typeof readBuild> =>
  readBuild({ kind, text }, VERSIONS);
const messageOf = (result: Result<unknown, Refusal>): string =>
  result.ok ? 'taken' : `${result.error.code}: ${result.error.message}`;

describe('reading a build', () => {
  it('names the game by the root element and refuses any other root', () => {
    expect(read(POE1)).toEqual({ ok: true, value: { game: 'poe1', id: buildId(POE1), xml: POE1 } });
    expect(read(POE2)).toEqual({ ok: true, value: { game: 'poe2', id: buildId(POE2), xml: POE2 } });
    expect(read(codeOf(POE2), 'code')).toEqual({
      ok: true,
      value: { game: 'poe2', id: buildId(POE2), xml: POE2 },
    });
    for (const other of ['<PathOfBuilding3/>', '<pathofbuilding/>', '<html/>', `<a>${POE1}</a>`]) {
      const refused = read(other);
      expect(messageOf(refused)).toMatch(/^bad-build: .*root element is neither/u);
    }
  });

  it('opens a code or an XML to its game with no served version, and answers null for a text that is no build', () => {
    const newer = POE2.replace('1_0', '9_9').replace('0_1', '7_7');
    expect(read(newer).ok).toBe(false);
    expect([POE1, codeOf(POE1), POE2, codeOf(newer)].map(opens)).toEqual([
      { game: 'poe1' },
      { game: 'poe1' },
      { game: 'poe2' },
      { game: 'poe2' },
    ]);
    const others = ['', 'hello', '<html></html>', '<PathOfBuilding>', codeOf('<html/>')];
    expect(others.map(opens)).toEqual(others.map(() => null));
  });

  it('answers the id that buildId gives the same text, from a text, a code and a file', async () => {
    const recorded = readFixture('apps/browser-ext/test/fixtures/pobbin/poe2/build-poe2.pob.txt');
    const code = recorded.split('\n', 1)[0] ?? '';
    const xml = inflateSync(Buffer.from(code, 'base64url')).toString('utf8');
    const answers = [
      read(code, 'code'),
      read(xml),
      await readBuildFile('C:\\b.txt', diskOf(Buffer.from(code)), VERSIONS),
      await readBuildFile('C:\\b.xml', diskOf(Buffer.from(`\u{FEFF}${xml}`)), VERSIONS),
    ];
    const ids = answers.map((answer) => (answer.ok ? answer.value.id : answer.error.message));
    expect(ids).toEqual(answers.map(() => buildId(xml)));
  });

  it('refuses a target or tree version PoB does not serve and names it', () => {
    const twoTrees = POE1.replace('</Tree>', '<Spec treeVersion="3_99"/></Tree>');
    expect(read(twoTrees)).toEqual({
      ok: false,
      error: {
        code: 'bad-build',
        message:
          'This is no build Path of Building can load: PoB 2.69.1 has no passive tree of the version 3_99.',
        hint: 'its newest tree is 3_25',
      },
    });
    expect(read(twoTrees.replace('3_99', '3_24')).ok).toBe(true);
    expect(read(POE2.replace('0_1', '3_0'))).toEqual({
      ok: false,
      error: {
        code: 'bad-build',
        message:
          'This is no build Path of Building can load: PoB does not serve the target version 3_0.',
        hint: 'a poe2 build has the target version 0_1',
      },
    });
    for (const none of [POE1.replace(' targetVersion="3_0"', ''), '<PathOfBuilding/>']) {
      expect(messageOf(read(none))).toContain('it has no targetVersion');
    }
  });

  it('takes a tree with no version, which PoB gives its default one', () => {
    expect(read(POE1.replace(' treeVersion="3_25"', '')).ok).toBe(true);
  });

  it('reads versions as text: attribute order, quotes and entities change nothing, a number look-alike is no version', () => {
    const other = POE1.replace(
      '<Build targetVersion="3_0"/>',
      `<Build a="1"\r\n targetVersion='3_0' b="&quot;"/>`,
    );
    expect(read(other).ok).toBe(true);
    for (const version of ['3', '0x10', '1e5', '03_0', '3_0 ', '3&#95;0']) {
      expect(read(POE1.replace('3_0', version)).ok, version).toBe(false);
    }
  });

  it('quotes nothing of the content but a version that looks like one', () => {
    const secret = 'my <private> text';
    const texts = [
      `<PathOfBuilding><Build targetVersion="my private"/></PathOfBuilding>`,
      `<PathOfBuilding><private-text></PathOfBuilding>`,
      `<private/>`,
      secret,
    ];
    for (const text of texts) {
      expect(messageOf(read(text))).toMatch(/^bad-build: /u);
      expect(JSON.stringify(read(text))).not.toContain('private');
    }
  });

  it('reads UTF-8 and refuses a broken byte', async () => {
    const text = POE2.replace('<Tree>', '<Items><Item id="1">Möbius – кольцо</Item></Items><Tree>');
    const bytes = Buffer.from(text);
    const broken = Buffer.from(bytes);
    broken[bytes.indexOf('ö') + 1] = 0x20;
    expect(read(codeOf(bytes), 'code')).toEqual({
      ok: true,
      value: { game: 'poe2', id: buildId(text), xml: text },
    });
    expect(messageOf(read(codeOf(broken), 'code'))).toBe(
      'bad-build: This is no build Path of Building can load: it holds bytes that are not UTF-8.',
    );
    const file = await readBuildFile('C:\\b.xml', diskOf(bytes), VERSIONS);
    expect(file.ok && file.value.xml).toBe(text);
    expect(messageOf(await readBuildFile('C:\\b.xml', diskOf(broken), VERSIONS))).toMatch(
      /^bad-build: .*not UTF-8/u,
    );
    expect(messageOf(read(POE2.replace('1_0', '1_0\uD800')))).toContain('half of a Unicode');
  });

  it('drops a byte order mark of a file, a code and a text', async () => {
    const marked = `\u{FEFF}${POE1}`;
    const plain = { ok: true, value: { game: 'poe1', id: buildId(POE1), xml: POE1 } };
    expect(read(marked)).toEqual(plain);
    expect(read(codeOf(marked), 'code')).toEqual(plain);
    const file = await readBuildFile('C:\\b.xml', diskOf(Buffer.from(marked)), VERSIONS);
    expect(file.ok && file.value.xml).toBe(POE1);
  });

  it('refuses a text over the limit by its bytes, not its characters', () => {
    const filled = (filler: string): string =>
      POE1.replace('<Tree>', `<Notes>${filler}</Notes><Tree>`);
    const room = MAX_BUILD_BYTES - filled('').length;
    expect(messageOf(read(filled('ö'.repeat(room / 2 + 1))))).toContain('over 10 MB');
  });
});

type Disk = BuildFileReader & { readonly calls: string[] };
type Planted = Partial<{
  readonly kind: 'file' | 'dir' | 'other' | 'absent';
  readonly sizeBytes: number;
}>;

const diskOf = (bytes: Uint8Array, planted: Planted = {}): Disk => {
  const calls: string[] = [];
  return {
    calls,
    kind: async () => {
      calls.push('kind');
      return Promise.resolve(planted.kind ?? 'file');
    },
    fileStamp: async () => {
      calls.push('stamp');
      return Promise.resolve({ sizeBytes: planted.sizeBytes ?? bytes.length, modifiedAtMs: 7.5 });
    },
    readRange: async (_, start, length) => {
      calls.push(`read ${String(length)}`);
      return Promise.resolve(bytes.subarray(start, start + length));
    },
  };
};

describe('a file', () => {
  it('is refused by its path, kind, extension or size before the read, a code at its limit', async () => {
    const bytes = Buffer.from(POE1);
    const no = async (path: string, planted: Planted = {}) => {
      const disk = diskOf(bytes, planted);
      return [messageOf(await readBuildFile(path, disk, VERSIONS)), disk.calls] as const;
    };
    const inDrive = 'file-unreadable: The file cannot be read: its path must be absolute';
    for (const path of [
      '\\\\server\\share\\b.xml',
      '//server/b.xml',
      '\\\\?\\C:\\b.xml',
      '\\\\.\\C:\\b.xml',
      'b.xml',
      'C:b.xml',
      '\\b.xml',
      '',
    ]) {
      const [message, calls] = await no(path);
      expect(message, path).toContain(inDrive);
      expect(calls, path).toEqual([]);
    }
    for (const path of [
      'C:\\CON',
      'C:\\a\\con.xml',
      'C:\\nul .txt',
      'C:\\LPT1.a.xml',
      'C:\\COM¹.xml',
      'C:\\aux\\b.xml',
      'C:/PRN/b.xml',
      'C:\\CONIN$.xml',
    ]) {
      const [message, calls] = await no(path);
      expect(message, path).toContain('names a device');
      expect(calls, path).toEqual([]);
    }
    for (const path of ['C:\\a.txt:b.xml', 'C:\\a?.xml', 'C:\\a\u0000.xml']) {
      const [message, calls] = await no(path);
      expect(message, path).toContain('stands in no file name');
      expect(calls, path).toEqual([]);
    }
    expect(await no('C:\\x.xml', { kind: 'dir' })).toEqual([
      'file-unreadable: The file cannot be read: there is no plain file at this path.',
      ['kind'],
    ]);
    expect((await no('C:\\b.xml.lnk'))[1]).toEqual(['kind']);
    expect((await no('C:\\b.xml.lnk'))[0]).toContain('ends in .xml');
    expect(await no('C:\\b.xml', { sizeBytes: MAX_BUILD_BYTES + 1 })).toEqual([
      'file-unreadable: The file cannot be read: it is over 10 MB.',
      ['kind', 'stamp'],
    ]);
    const bomb = codeOf(Buffer.alloc(MAX_BUILD_BYTES + 1, ' '));
    expect(bomb.length).toBeLessThan(20_000);
    expect(messageOf(read(bomb, 'code'))).toMatch(/^bad-build: .*grows past the size limit/u);
  });

  it('is read with its stamp, an .xml as XML and a .txt as a code, names like a device included', async () => {
    const stamp = (sizeBytes: number) => ({ sizeBytes, modifiedAtMs: 7.5 });
    const code = codeOf(POE2);
    for (const path of ['c:\\My Builds\\Кольцо.XML', 'D:/a/../console.xml', 'C:\\com10.xml']) {
      expect(await readBuildFile(path, diskOf(Buffer.from(POE1)), VERSIONS), path).toEqual({
        ok: true,
        value: { game: 'poe1', id: buildId(POE1), xml: POE1, fileStamp: stamp(POE1.length) },
      });
    }
    expect(await readBuildFile('C:\\b.txt', diskOf(Buffer.from(code)), VERSIONS)).toEqual({
      ok: true,
      value: { game: 'poe2', id: buildId(POE2), xml: POE2, fileStamp: stamp(code.length) },
    });
    expect(
      messageOf(await readBuildFile('C:\\b.txt', diskOf(Buffer.from(POE1)), VERSIONS)),
    ).toContain('outside base64');
  });

  it('that grew or shrank between the size and the read is refused, at most one byte more read', async () => {
    for (const sizeBytes of [POE1.length - 5, POE1.length + 5]) {
      const disk = diskOf(Buffer.from(POE1), { sizeBytes });
      expect(messageOf(await readBuildFile('C:\\b.xml', disk, VERSIONS))).toContain(
        'changed while it was read',
      );
      expect(disk.calls.at(-1)).toBe(`read ${String(sizeBytes + 1)}`);
    }
  });

  it('that the disk refuses names the code of the error and not its text', async () => {
    const disk: BuildFileReader = {
      ...diskOf(Buffer.from(POE1)),
      readRange: async () =>
        Promise.reject(Object.assign(new Error('private text'), { code: 'EBUSY' })),
    };
    expect(messageOf(await readBuildFile('C:\\b.xml', disk, VERSIONS))).toBe(
      'file-unreadable: The file cannot be read: the disk answered EBUSY.',
    );
  });
});

describe('the file of a held build', () => {
  const source = { kind: 'file', path: 'C:\\b.xml' } as const;
  const fileStamp = { sizeBytes: 10, modifiedAtMs: 1000.25 } as const;
  const now = (stamp: typeof fileStamp | { sizeBytes: number; modifiedAtMs: number }) => ({
    fileStamp: async () => Promise.resolve(stamp),
  });

  it('is the same, changed by size or by time, or unreadable with the reason', async () => {
    const build = { source, fileStamp };
    expect(await sourceState(build, now({ ...fileStamp }))).toEqual({ kind: 'same' });
    expect(await sourceState(build, now({ ...fileStamp, sizeBytes: 11 }))).toEqual({
      kind: 'changed',
    });
    expect(await sourceState(build, now({ ...fileStamp, modifiedAtMs: 1000.5 }))).toEqual({
      kind: 'changed',
    });
    const gone = {
      fileStamp: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOENT' })),
    };
    expect(await sourceState(build, gone)).toEqual({
      kind: 'unreadable',
      reason: 'the disk answered ENOENT',
    });
  });

  it('is none for a code, a text and a change', async () => {
    const build = { source: { kind: 'code' }, fileStamp: null } as const;
    expect(await sourceState(build, now(fileStamp))).toEqual({ kind: 'no-file' });
  });
});
