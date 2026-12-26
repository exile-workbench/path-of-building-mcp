// @layer unit. S43 R32, AC57, AC72: the command `export` over a disk in memory. That PoB's own import reads the code is test/export.e2e.test.ts.
import { describe, expect, it } from 'vitest';
import { decodeExportCode } from '../builds/export-code.ts';
import { exportCommand } from '../commands/export.ts';
import { loadCommand } from '../commands/load.ts';
import { DATA } from './disk.testkit.ts';
import { encodeExportCode } from './export.ts';
import { sha256Of } from './records.ts';
import { savesBench, type SavesBench, textWith } from './saves.testkit.ts';

const EXPORTS = `${DATA}\\pob\\exports`;

const exported = async (t: SavesBench, id: string) => t.run(exportCommand, { build_id: id });

/** Hex that does not pack, the same at every run. */
const noise = (length: number): string =>
  Array.from({ length: Math.ceil(length / 64) }, (_, at) => sha256Of(Buffer.from(String(at))))
    .join('')
    .slice(0, length);
/** A build whose code has exactly `length` characters. A character of the noise is some 0.7 of one of the code. */
const textOfCode = (length: number): string => {
  const all = noise(length * 2);
  const missing = (size: number): number =>
    length - encodeExportCode(textWith(all.slice(0, size))).length;
  let size = length;
  for (let step = 0; step < 100 && missing(size) !== 0; step += 1) {
    size += missing(size);
  }
  expect(missing(size)).toBe(0);
  return textWith(all.slice(0, size));
};
/** A build whose code is too long for an answer. */
const longText = (tag: string): string => textWith(`${tag}${noise(20_000)}`);
const exportNames = ({ disk }: SavesBench): readonly string[] =>
  disk.paths().filter((path) => path.startsWith(EXPORTS));

describe('a code', () => {
  it('stands in the answer up to 12,000 characters, one more gives the file', async () => {
    const t = savesBench();
    const xml = textOfCode(12_000);
    const id = await t.hold(xml);
    const code = encodeExportCode(xml);
    const short = await exported(t, id);
    expect(short).toMatchObject({ ok: true, data: { kind: 'code', length: 12_000, code } });
    expect('text' in short && short.text.split('\n').at(-1)).toBe(code);
    expect(exportNames(t)).toEqual([]);

    // Base64 goes by four: this is the next length there is.
    const longer = textOfCode(12_004);
    const longId = await t.hold(longer);
    const path = `${EXPORTS}\\${longId}.txt`;
    const long = await exported(t, longId);
    expect(long).toMatchObject({ data: { kind: 'file', length: 12_004, path } });
    expect(JSON.stringify(long)).not.toContain(encodeExportCode(longer).slice(0, 100));
    expect('text' in long && long.text).toContain(`stands in ${path}`);
    expect('text' in long && long.text).toContain('The file is not for keeping');
    expect(exportNames(t)).toEqual([path]);
    expect(await t.text(loadCommand, { file: path })).toContain(`Loaded build ${longId} `);
    expect(await t.text(loadCommand, { code })).toContain(`Loaded build ${id} `);
  });

  it('is the held text, letter for letter, in the alphabet PoB writes', () => {
    const xml = textWith('Зимний орб ö 指輪', noise(5000));
    const code = encodeExportCode(xml);
    expect(code).toMatch(/^[\w-]+={0,2}$/u);
    expect(code.length % 4).toBe(0);
    const read = decodeExportCode(code, 100_000);
    expect(read.ok && Buffer.from(read.value).toString()).toBe(xml);
  });

  it('that cannot be written is refused and leaves nothing', async () => {
    const t = savesBench();
    const id = await t.hold(longText('one'));
    // The first one also lets the build join its line.
    await exported(t, id);
    t.disk.start();
    await exported(t, id);
    const call = t.disk.calls.indexOf(`writeFlushed ${id}.txt.tmp`);
    t.disk.remove(`${EXPORTS}\\${id}.txt`);
    t.disk.start([{ call, moment: 'half', act: { kind: 'fail', code: 'ENOSPC' } }]);
    expect(await t.text(exportCommand, { build_id: id })).toMatch(
      /^save-failed: .*could not be written: ENOSPC/u,
    );
    expect(exportNames(t)).toEqual([]);
  });

  it('of a build that is not held is none, and an unknown rewriting is told', async () => {
    const t = savesBench();
    expect(await exported(t, 'b000000000000')).toMatchObject({ code: 'unknown-build' });
    const source = { kind: 'change', parent: 'b000000000000', changes: [] } as const;
    const id = await t.hold(textWith('made'), { source });
    expect(await t.text(exportCommand, { build_id: id })).toContain(
      'Whether Path of Building rewrote a line of an item nobody changed is not known',
    );
  });
});

describe('the 51st export', () => {
  it('removes the oldest one alone', async () => {
    const t = savesBench();
    const names = Array.from(
      { length: 49 },
      (_, at) => `${EXPORTS}\\b${String(at).padStart(12, '0')}.txt`,
    );
    const others = [`${EXPORTS}\\notes.txt`, `${EXPORTS}\\b000000000000.xml`];
    // The oldest by time is not the first by name.
    const oldest = names[30] ?? '';
    for (const path of [...others, oldest, ...names.filter((name) => name !== oldest)]) {
      t.disk.addDir(EXPORTS);
      t.disk.create(path, 'a code');
    }
    const fiftieth = await t.hold(longText('one'));
    await exported(t, fiftieth);
    await exported(t, fiftieth);
    const full = [...others, ...names, `${EXPORTS}\\${fiftieth}.txt`];
    expect(new Set(exportNames(t))).toEqual(new Set(full));

    const last = await t.hold(longText('two'));
    await exported(t, last);
    const left = [...full.filter((path) => path !== oldest), `${EXPORTS}\\${last}.txt`];
    expect(new Set(exportNames(t))).toEqual(new Set(left));
  });
});
