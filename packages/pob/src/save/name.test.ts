// @layer unit. S43 R24, R25, AC54, AC55: which names and which places a save takes, over folders in memory.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DATA, MemoryDisk } from './disk.testkit.ts';
import { cleanName, ownFolder, type SaveFolders, targetOf, WORKBENCH_SAVES } from './name.ts';

const BUILDS = 'D:\\Builds';
const HERE = `${BUILDS}\\Exile Workbench`;
const FOLDERS: SaveFolders = {
  ...{ dataDir: DATA, builds: { poe1: null, poe2: BUILDS }, rules: WORKBENCH_SAVES },
} as const;

type Asked = { readonly name: string } | { readonly file: string };
const disk = (held: Readonly<Record<string, string>> = {}): MemoryDisk =>
  new MemoryDisk({ [`${BUILDS}\\his.xml`]: 'his', [`${DATA}\\pob\\exports\\a.xml`]: 'x', ...held });
const target = async (asked: Asked, on = disk(), folders = FOLDERS) =>
  targetOf({ ...asked, game: 'poe2', folders, files: on.files });
const at = (path: string) => ({ ok: true, value: { path, exists: false } }) as const;
const thereAt = (path: string) => ({ ok: true, value: { path, exists: true } }) as const;

describe('a bad name', () => {
  const BAD: readonly (readonly [string, string, string])[] = [
    ['', 'it is empty', 'build'],
    ['a'.repeat(101), 'it is over 100 characters', 'a'.repeat(100)],
    ['a/b', 'it holds one of \\ / : * ? " < > | or a control character', 'a-b'],
    ['..\\..\\a', 'it holds one of \\ / : * ? " < > | or a control character', '..-..-a'],
    ['a:b', 'it holds one of \\ / : * ? " < > | or a control character', 'a-b'],
    ['tab\there', 'it holds one of \\ / : * ? " < > | or a control character', 'tab-here'],
    ['.', 'it ends in a dot or a space', 'build'],
    ['..', 'it ends in a dot or a space', 'build'],
    ['boss.', 'it ends in a dot or a space', 'boss'],
    ['boss ', 'it ends in a dot or a space', 'boss'],
    ['con', 'Windows keeps this name for a device', 'build con'],
    ['COM1.backup', 'Windows keeps this name for a device', 'build COM1.backup'],
    ['Lpt9', 'Windows keeps this name for a device', 'build Lpt9'],
    ['\uD83D', 'it holds half of a Unicode character', '\uFFFD'],
  ] as const;

  it('is refused with a clean one offered', async () => {
    const on = disk();
    for (const [name, why, clean] of BAD) {
      const refusal = {
        ok: false,
        error: {
          code: 'bad-arguments',
          message: `This is no name for a file: ${why}.`,
          hint: `"${clean}" can be used`,
        },
      };
      expect(await target({ name }, on), JSON.stringify(name)).toEqual(refusal);
      expect(await target({ name: clean }, on), clean).toEqual(at(`${HERE}\\${clean}.xml`));
    }
    expect(await target({ file: `${BUILDS}\\boss .xml` }, on)).toMatchObject({
      error: { hint: '"boss" can be used' },
    });
    expect(await target({ file: `${BUILDS}\\${'a'.repeat(101)}.xml` }, on)).toMatchObject({
      error: { code: 'bad-arguments' },
    });
    expect(on.calls.filter((call) => !call.startsWith('kind'))).toEqual([]);
  });

  it('gets a clean one that is always taken, and a good name stays as it is', async () => {
    const part = fc.constantFrom('con', 'COM1', '.', ' ', '\\', ':', 'ö', '\u{1F48D}', '\uD83D');
    const names = fc.array(fc.oneof(part, fc.string({ unit: 'binary', maxLength: 3 })), {
      maxLength: 110,
      size: 'max',
    });
    const on = disk();
    await fc.assert(
      fc.asyncProperty(names, async (parts) => {
        const clean = cleanName(parts.join(''));
        expect(await target({ name: clean }, on)).toEqual(at(`${HERE}\\${clean}.xml`));
        expect(cleanName(clean)).toBe(clean);
      }),
      { numRuns: 25 },
    );
    for (const name of ['Зимний орб', 'boss 2.1', '指輪', 'console', '.hidden']) {
      expect(cleanName(name)).toBe(name);
    }
  });
});

describe('a new file outside the builds folder', () => {
  const outside = { ok: false, error: { code: 'outside-folder' } } as const;

  it('is refused, through a junction too', async () => {
    const on = disk();
    on.addJunction(`${BUILDS}\\link`, 'E:\\else\\where');
    on.addJunction('D:\\to builds', BUILDS);
    const files = [
      'D:\\other.xml',
      'D:\\Builds2\\a.xml',
      `${BUILDS}\\..\\a.xml`,
      `${BUILDS}\\link\\a.xml`,
      `${DATA}\\pob\\saves\\a.xml`,
      `${DATA}\\pob\\exports\\a.xml`,
    ];
    for (const file of files) {
      expect(await target({ file }, on), file).toMatchObject(outside);
    }
    expect(await target({ file: 'd:/builds/sub/new.XML' }, on)).toEqual(
      at('d:\\builds\\sub\\new.XML'),
    );
    expect(await target({ file: 'D:\\to builds\\a.xml' }, on)).toEqual(at(`${BUILDS}\\a.xml`));
    expect(on.calls.filter((call) => !call.startsWith('kind'))).toEqual([]);
  });

  it('is refused for a name too when the own folder leads out of the builds', async () => {
    const on = disk();
    on.addJunction(HERE, 'E:\\else\\where');
    expect(await target({ name: 'a' }, on)).toMatchObject(outside);
  });

  it('is refused as a path while the folder of builds is not set, and a name goes into the data folder', async () => {
    const folders = { ...FOLDERS, builds: { poe1: BUILDS, poe2: null } } as const;
    expect(await target({ file: `${BUILDS}\\a.xml` }, disk(), folders)).toMatchObject(outside);
    const own = ownFolder('poe2', folders);
    expect(own).toBe(`${DATA}\\pob\\saved\\poe2`);
    expect(await target({ name: 'a' }, disk(), folders)).toEqual(at(`${own}\\a.xml`));
    const again = disk({ [`${own}\\a.xml`]: 'saved' });
    expect(await target({ name: 'A' }, again, folders)).toEqual(thereAt(`${own}\\a.xml`));
  });
});

describe('a file that is there', () => {
  it('is found wherever it lies, by its real place', async () => {
    const on = disk({ 'E:\\mine\\his.xml': 'his' });
    on.addJunction('D:\\to mine', 'E:\\mine');
    expect(await target({ file: 'D:\\to mine\\his.xml' }, on)).toEqual(
      thereAt('E:\\mine\\his.xml'),
    );
    expect(await target({ file: 'D:\\BUILDS\\HIS.xml' }, on)).toEqual(
      thereAt(`${BUILDS}\\his.xml`),
    );
  });

  it('is refused by the form of its path, by what it is and on a share', async () => {
    const on = disk();
    on.addDir(`${BUILDS}\\folder.xml`);
    on.addJunction('D:\\share', '\\\\server\\builds');
    const cases = [
      ['Builds\\a.xml', 'file-unreadable'],
      ['\\\\server\\builds\\a.xml', 'file-unreadable'],
      ['D:\\share\\a.xml', 'file-unreadable'],
      [`${BUILDS}\\his.xml:stream.xml`, 'file-unreadable'],
      [`${BUILDS}\\nul.xml`, 'file-unreadable'],
      [`${BUILDS}\\a.txt`, 'bad-arguments'],
      [`${BUILDS}\\folder.xml`, 'bad-arguments'],
    ] as const;
    for (const [file, code] of cases) {
      expect(await target({ file }, on), file).toMatchObject({ ok: false, error: { code } });
    }
  });

  it('is refused when its place cannot be read', async () => {
    const on = disk();
    on.start([{ call: 0, moment: 'before', act: { kind: 'fail', code: 'EACCES' } }]);
    expect(await target({ file: `${BUILDS}\\his.xml` }, on)).toEqual({
      ok: false,
      error: {
        code: 'file-unreadable',
        message: 'The place of this file cannot be read: EACCES.',
      },
    });
  });
});
