// @layer unit. S43 R24, R26, R28, R31, AC35, AC40, AC42, AC48, AC56, AC59, AC60: the command `save` over a disk in memory. What a real PoB makes of the saved file is test/save.e2e.test.ts.
import { describe, expect, it } from 'vitest';
import { buildsCommand } from '../commands/builds.ts';
import { fileNoteOf } from '../commands/held-build.ts';
import { fakePool } from '../commands/pool.testkit.ts';
import { saveCommand } from '../commands/save.ts';
import { statsCommand } from '../commands/stats.ts';
import { COPIES, DATA, MemoryDisk, RECORDS } from './disk.testkit.ts';
import { sha256Of } from './records.ts';
import { BUILDS, savesBench, type SavesBench, textWith } from './saves.testkit.ts';

const HERE = `${BUILDS}\\Exile Workbench`;
const HIS = `${BUILDS}\\Зимний орб.xml`;
const COPY = `${COPIES}\\Зимний орб.20261214T052207Z.xml`;
const WORDS = 'да, замени мой файл';
const OLD = textWith('old');
const NEW = textWith('new');

const save = async (t: SavesBench, args: Readonly<Record<string, unknown>>): Promise<string> =>
  t.text(saveCommand, args);
const hisDisk = (text = OLD): MemoryDisk => new MemoryDisk({ [HIS]: text });
/** The files outside the stores of builds and lines. */
const written = ({ disk }: SavesBench): readonly string[] =>
  disk.paths().filter((path) => !/\\pob\\(?:builds|lines)\\/u.test(path));

describe('a target that exists', () => {
  it('is refused, named and untouched', async () => {
    const t = savesBench(hisDisk());
    const id = await t.hold(NEW);
    const stamp = await t.disk.files.fileStamp(HIS);
    expect(await save(t, { build_id: id, file: HIS })).toContain(
      `own-file: Nothing was written: the file ${HIS} is the user's, the module did not write what is in it. They have to be asked whether build ${id} may replace it. A copy of their file is made first.`,
    );
    expect([t.disk.text(HIS), await t.disk.files.fileStamp(HIS)]).toEqual([OLD, stamp]);
    expect(written(t)).toEqual([HIS]);

    expect(await save(t, { build_id: id, name: 'mine' })).toMatch(/^Saved build/u);
    const own = `${HERE}\\mine.xml`;
    const ownStamp = await t.disk.files.fileStamp(own);
    const other = await t.hold(OLD);
    const before = written(t);
    expect(await save(t, { build_id: other, name: 'MINE' })).toMatch(
      /^file-exists: .*This module wrote it, and nobody changed it since\.\nhint: .*module-file/u,
    );
    expect([t.disk.text(own), await t.disk.files.fileStamp(own)]).toEqual([NEW, ownStamp]);
    expect(written(t)).toEqual(before);
  });

  it('of the module itself is replaced with the word module-file, after a copy', async () => {
    const t = savesBench();
    await save(t, { build_id: await t.hold(OLD), name: 'mine' });
    const id = await t.hold(NEW);
    const text = await save(t, { build_id: id, name: 'mine', replace: 'module-file' });
    const copy = `${COPIES}\\mine.20261214T052207Z.xml`;
    expect(text).toContain(
      `It replaced an earlier file of this module\nThe old file is kept as ${copy}`,
    );
    expect([t.disk.text(`${HERE}\\mine.xml`), t.disk.text(copy)]).toEqual([NEW, OLD]);
  });

  it('when it came while the build was measured stays', async () => {
    const t = savesBench();
    const id = await t.hold(NEW);
    const both = await Promise.all([
      save(t, { build_id: id, name: 'mine' }),
      save(t, { build_id: id, name: 'mine' }),
    ]);
    const second = both.filter((text) => !text.startsWith('Saved build'));
    expect(second).toEqual([
      expect.stringMatching(/^file-exists: Nothing was written: a file came to/u),
    ]);
  });

  it('is named by one of `name` and `file`', async () => {
    const t = savesBench();
    const id = await t.hold(NEW);
    for (const args of [{}, { name: 'a', file: HIS }]) {
      expect(await save(t, { build_id: id, ...args })).toMatch(/^bad-arguments: .*exactly one of/u);
    }
    expect(written(t)).toEqual([]);
  });
});

describe("the user's file", () => {
  it('is replaced on his words only, after a copy', async () => {
    const t = savesBench(hisDisk());
    const id = await t.hold(NEW);
    expect(await save(t, { build_id: id, file: HIS, replace: 'module-file' })).toMatch(
      /^own-file: /u,
    );
    for (const empty of ['', ' \n ']) {
      expect(await save(t, { build_id: id, file: HIS, owner_words: empty })).toMatch(
        /^bad-arguments: .*owner_words: has to quote what the user said, it is empty/u,
      );
    }
    expect(written(t)).toEqual([HIS]);

    const text = await save(t, { build_id: id, file: HIS, owner_words: WORDS });
    expect(text).toContain(`on the user's words: "${WORDS}"\nThe old file is kept as ${COPY}`);
    expect(t.disk.text(HIS)).toBe(NEW);
    expect(sha256Of(await t.disk.files.readBytes(COPY))).toBe(sha256Of(Buffer.from(OLD)));
    const record = t.disk.paths().find((path) => path.startsWith(RECORDS)) ?? '';
    expect(t.disk.text(record)).toContain(`"ownerWords":"${WORDS}"`);
  });

  it.each([
    ['another program', '<project><modelVersion>4.0.0</modelVersion></project>'],
    ['nobody that can be told, cut in the middle', OLD.slice(0, -5)],
    ['nobody that can be told, empty', ''],
  ])('of %s is never replaced, whatever he said', async (_, text) => {
    const t = savesBench(hisDisk(text));
    const id = await t.hold(NEW);
    expect(await save(t, { build_id: id, file: HIS, owner_words: WORDS })).toMatch(
      /^own-file: Nothing was written: the file .* is no build of Path of Building.*\nhint: another `name`/u,
    );
    expect(t.disk.text(HIS)).toBe(text);
    expect(written(t)).toEqual([HIS]);
  });

  it('of the other game is a build too', async () => {
    const t = savesBench(hisDisk('<PathOfBuilding><Build/></PathOfBuilding>'));
    const id = await t.hold(NEW);
    expect(await save(t, { build_id: id, file: HIS, owner_words: WORDS })).toMatch(/^Saved build/u);
  });

  it('that holds the same bytes is already so: nothing is written, no copy is made', async () => {
    const t = savesBench(hisDisk(NEW));
    const id = await t.hold(NEW);
    expect(await save(t, { build_id: id, file: HIS, owner_words: WORDS })).toContain(
      `Already so: ${HIS} holds build ${id} byte for byte`,
    );
    expect(written(t)).toEqual([HIS]);
  });

  it('that another program writes meanwhile keeps what it wrote', async () => {
    const t = savesBench(hisDisk());
    const id = await t.hold(NEW);
    const engines = fakePool(async (request) => {
      t.disk.writeInto(HIS, 'his newest');
      return t.answerTo(request);
    });
    const args = { build_id: id, file: HIS, owner_words: WORDS };
    const call = { ...t.call, engines };
    expect(await saveCommand.run(args, call)).toMatchObject({ code: 'file-changed' });
    expect(t.disk.text(HIS)).toBe('his newest');
  });
});

describe('a program with folders of its own', () => {
  const RULES = {
    ownFolder: 'a-tool',
    replacesOnlyInFolders: true,
    howToSet: 'give the flag --builds',
  } as const;

  it("replaces the user's file in the folder of builds alone, and says how to set one", async () => {
    const elsewhere = 'E:\\mine\\old.xml';
    const t = savesBench(new MemoryDisk({ [HIS]: OLD, [elsewhere]: OLD }), BUILDS, RULES);
    const id = await t.hold(NEW);
    expect(await save(t, { build_id: id, file: elsewhere, owner_words: WORDS })).toMatch(
      /^outside-folder: .*only inside the folders of builds.*\nhint: .*give the flag --builds/u,
    );
    expect(t.disk.text(elsewhere)).toBe(OLD);
    expect(await save(t, { build_id: id, file: HIS, owner_words: WORDS })).toMatch(/^Saved build/u);
  });

  it('saves under its own name there, and replaces its own file with no folder set', async () => {
    const t = savesBench(new MemoryDisk(), BUILDS, RULES);
    await save(t, { build_id: await t.hold(NEW), name: 'mine' });
    expect(t.disk.text(`${BUILDS}\\a-tool\\mine.xml`)).toBe(NEW);

    const none = savesBench(new MemoryDisk(), null, RULES);
    await save(none, { build_id: await none.hold(OLD), name: 'mine' });
    const again = { build_id: await none.hold(NEW), name: 'mine', replace: 'module-file' };
    expect(await save(none, again)).toMatch(/^Saved build/u);
  });
});

describe('after a save', () => {
  it('the build is named by its file', async () => {
    const t = savesBench();
    const id = await t.hold(NEW, { label: 'the old name' });
    expect(await t.text(statsCommand, { build_id: id })).toContain('"the old name"');
    const text = await save(t, { build_id: id, name: 'boss 2.1' });
    expect(text).toContain(`Saved build ${id} to ${HERE}\\boss 2.1.xml`);
    expect(text).toContain('The build is named "boss 2.1" from now on');
    expect(text).toContain(
      'If Path of Building has this file open, open it again, or its next save puts the old one back',
    );
    const next = await t.text(statsCommand, { build_id: id });
    expect(next).toContain('"boss 2.1"');
    for (const each of [text, next]) {
      expect(each).not.toContain('the old name');
    }
    expect(await t.lines.lineOf(id)).toMatch(/^l[0-9a-f]{12}$/u);
  });

  it('what fails behind the file is told, and the file stays', async () => {
    const first = savesBench();
    const id = await first.hold(NEW);
    first.disk.start();
    await save(first, { build_id: id, name: 'one' });
    const call = first.disk.calls.indexOf(`writeFlushed ${id}.json.tmp`);

    const t = savesBench();
    await t.hold(NEW, { label: 'the old name' });
    const act = { kind: 'fail', code: 'ENOSPC' } as const;
    t.disk.start([{ call, moment: 'before', act }]);
    const text = await save(t, { build_id: id, name: 'one' });
    expect(text).toContain(`Saved build ${id}`);
    expect(text).toContain('- the build keeps the name "the old name": ENOSPC');
    expect(t.disk.text(`${HERE}\\one.xml`)).toBe(NEW);
  });
});

describe("the module's own write", () => {
  it('is not called a change on disk, another one is', async () => {
    const t = savesBench(hisDisk());
    const fileStamp = await t.disk.files.fileStamp(HIS);
    const id = await t.hold(OLD, { source: { kind: 'file', path: HIS }, fileStamp });
    const changed = await t.hold(NEW, { source: { kind: 'change', parent: id, changes: [] } });
    const noteNow = async () => {
      const held = await t.call.builds.list();
      return Promise.all(
        held
          .filter((build) => build.id === id)
          .map(async (build) => fileNoteOf(build, held, t.call)),
      );
    };
    const text = await save(t, { build_id: changed, file: HIS, owner_words: WORDS });
    expect(text).toMatch(/^Saved build/u);
    expect(text).not.toContain('changed on disk');
    // The stamp is another one than at the load: only the bytes say whose write it was.
    expect(await noteNow()).toEqual([{ state: 'same' }]);
    expect(await t.saves.isOwnWrite(HIS)).toBe(true);
    expect(await save(t, { build_id: changed, name: 'beside' })).not.toContain('changed on disk');

    t.disk.writeInto(HIS, textWith('theirs'));
    expect(await t.saves.isOwnWrite(HIS)).toBe(false);
    expect(await noteNow()).toEqual([{ state: 'changed', path: HIS }]);
    expect(await save(t, { build_id: changed, name: 'beside 2' })).toContain(
      `WARNING: the file ${HIS} changed on disk`,
    );
  });

  it('is watched for the build it saved, after a start too', async () => {
    const disk = hisDisk();
    const t = savesBench(disk);
    const id = await t.hold(NEW);
    await save(t, { build_id: id, file: HIS, owner_words: WORDS });
    const next = savesBench(disk);
    expect(await next.saves.savesOf(id)).toEqual([]);
    await next.saves.start();
    for (const { saves } of [t, next]) {
      expect(await saves.savesOf(id)).toEqual([{ state: 'same' }]);
      expect(await saves.savesOf('b000000000000')).toEqual([]);
    }
    disk.writeInto(HIS, OLD);
    expect(await next.saves.savesOf(id)).toEqual([{ state: 'changed', path: HIS }]);
    disk.remove(HIS);
    expect(await next.saves.savesOf(id)).toEqual([
      { state: 'unreadable', path: HIS, reason: 'ENOENT' },
    ]);
  });
});

describe('the file a build was saved to', () => {
  it('is named by every answer once another program wrote it, and once alone', async () => {
    const t = savesBench(hisDisk());
    const id = await t.hold(NEW);
    await save(t, { build_id: id, file: HIS, owner_words: WORDS });
    const answers = async (): Promise<readonly string[]> => [
      await t.text(statsCommand, { build_id: id }),
      await t.text(buildsCommand, {}),
    ];
    for (const text of await answers()) {
      expect(text).not.toContain('WARNING: the file');
      expect(text).not.toContain('it was saved to a file that changed since');
    }
    t.disk.writeInto(HIS, OLD);
    const [stats, builds] = await answers();
    expect(
      stats?.split(`the file ${HIS} this build was saved to holds something else now`),
    ).toHaveLength(2);
    expect(builds).toContain(`WARNING: it was saved to a file that changed since, ${HIS}`);
    t.disk.remove(HIS);
    expect((await answers())[0]).toContain(
      `whether the file ${HIS} this build was saved to is still the same is not known, ENOENT`,
    );
  });
});

describe('notes of the old file', () => {
  const noted = (tag: string, notes = '', ofTree = ''): string =>
    textWith(
      tag,
      `<Notes>\n${notes}\n</Notes><Tree><Spec nodes=""><Notes>${ofTree}</Notes></Spec></Tree>`,
    );
  const replacing = async (old: string, text: string): Promise<string> => {
    const t = savesBench(hisDisk(old));
    return save(t, { build_id: await t.hold(text), file: HIS, owner_words: WORDS });
  };

  it('are named with the copy that holds them', async () => {
    const lost = `The old file is kept as ${COPY}\nWARNING: the old file held notes that are not in the new one. They are in the copy above`;
    expect(await replacing(noted('old', 'buy a ring'), NEW)).toContain(lost);
    expect(await replacing(noted('old', '', 'of a tree'), noted('new', 'others'))).toContain(lost);
    for (const old of [OLD, noted('old'), noted('old', 'buy a ring')]) {
      const text = await replacing(old, noted('new', 'buy a ring'));
      expect(text).toContain(COPY);
      expect(text).not.toContain('held notes');
    }
  });
});

describe('no builds folder is set', () => {
  it('the answer says that PoB does not list the file', async () => {
    const t = savesBench(new MemoryDisk(), null);
    const text = await save(t, { build_id: await t.hold(NEW), name: 'mine' });
    expect(text).toContain(
      'Path of Building does not list this file: the setting `pob.buildsFolder` for Path of Exile 2 is empty',
    );
    expect(t.disk.text(`${DATA}\\pob\\saved\\poe2\\mine.xml`)).toBe(NEW);
    const set = savesBench();
    expect(await save(set, { build_id: await set.hold(NEW), name: 'mine' })).not.toContain(
      'does not list',
    );
  });
});

describe('the measured outputs', () => {
  it('refuse a save beyond the tolerance and pass one inside it', async () => {
    const t = savesBench();
    const life = Number(t.outputs.get('Life'));
    expect(life).toBeGreaterThan(0);
    const args = { build_id: await t.hold(NEW), name: 'mine' } as const;
    const other = life * (1 + 1e-8);
    t.moved.set('Life', other);
    expect(await save(t, args)).toContain(
      `save-failed: Nothing was written: the saved text gives other numbers than the build. Life: the build ${String(life)}, the text ${String(other)}.`,
    );
    for (let at = 1; at <= 12; at += 1) {
      t.moved.set(`Added ${String(at)}`, at === 1 ? Infinity : 'x');
    }
    const many = await save(t, args);
    expect(many).toContain('Added 1: the build not computed here, the text infinite');
    expect(many).toContain('; and 3 more outputs.');
    expect(written(t)).toEqual([]);

    t.moved.clear();
    t.moved.set('Life', life * (1 + 1e-10));
    expect(await save(t, args)).toContain(
      'An engine loaded the saved text: every output equals the one the build was measured at',
    );
  });

  it('that are none, or of another PoB, are said to be nothing to compare with', async () => {
    const cases = [
      [null, 'no earlier measurement of this build is kept'],
      ['f'.repeat(40), 'the build was measured on another commit of Path of Building'],
    ] as const;
    for (const [pin, why] of cases) {
      const t = savesBench();
      const id = await t.hold(NEW, { pin });
      t.moved.set('Life', 4321);
      const text = await save(t, { build_id: id, name: 'mine' });
      expect(text).toContain(`There was nothing to compare them with: ${why}`);
      expect(text).toContain('Life: 4,321');
    }
  });
});

describe('the lines PoB rewrote', () => {
  const ring = (id: string, line: string): string =>
    `<Item id="${id}">\nRarity: RARE\nStorm Bliss\nSapphire Ring\nImplicits: 0\n${line}\n</Item>`;
  const rings = (tag: string, first: string, second: string): string =>
    textWith(
      tag,
      `<Items activeItemSet="1">${ring('1', first)}${ring('2', second)}<ItemSet id="1"><Slot name="Ring 1" itemId="1"/><Slot name="Ring 2" itemId="2"/></ItemSet></Items>`,
    );

  it('stand in the refusal and in the answer, without the items the changes touched', async () => {
    const t = savesBench(hisDisk());
    const id = await t.hold(rings('a', '+10 to maximum Life', '+20 to maximum Life'));
    const changes = [{ kind: 'empty', slot: 'Ring 2' }] as const;
    const middle = await t.hold(rings('b', '+10 to maximum Life', '+21 to maximum Life'), {
      source: { kind: 'change', parent: id, changes },
    });
    const last = await t.hold(rings('c', '+11 to maximum Life', '+22 to maximum Life'), {
      source: { kind: 'change', parent: middle, changes: [] },
    });
    const refused = await save(t, { build_id: last, file: HIS });
    expect(refused).toMatch(/^own-file: /u);
    for (const text of [refused, await save(t, { build_id: last, name: 'mine' })]) {
      expect(text).toContain('rewrote 1 lines of items nobody changed');
      expect(text).toContain(
        '- Ring 1, Storm Bliss, Sapphire Ring: was "+10 to maximum Life", is "+11 to maximum Life"',
      );
    }
    expect(await save(t, { build_id: middle, name: 'middle' })).not.toContain('rewrote');
  });

  it('are not known when a build between is held no more', async () => {
    const t = savesBench();
    const source = { kind: 'change', parent: 'b000000000000', changes: [] } as const;
    expect(await save(t, { build_id: await t.hold(NEW, { source }), name: 'mine' })).toContain(
      'Whether Path of Building rewrote a line of an item nobody changed is not known: the build b000000000000 it was made of is held no more',
    );
  });
});
