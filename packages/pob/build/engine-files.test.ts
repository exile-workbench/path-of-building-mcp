// @layer module. The place file a build writes, over planted checkouts: both named with the commit they stand on, and nothing written while one is not there. The copies are proven by the programs that run on them.
import { join } from 'node:path';
import { tempFolder } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { createDisk } from '../src/host/disk.ts';
import { readPobPlace } from '../src/host/place.ts';
import { writePobPlace } from './engine-files.ts';

const COMMIT = '1'.repeat(40);

/** A checkout as git and Path of Building leave it, as far as the build looks. */
const plant = async (dir: string): Promise<void> => {
  const disk = createDisk();
  const files = [
    ['runtime', 'lua51.dll', 'MZ'],
    ['.git', 'HEAD', `${COMMIT}\n`],
  ] as const;
  for (const [folder, name, text] of files) {
    await disk.makeDir(join(dir, folder));
    await disk.writeBytes(join(dir, folder, name), Buffer.from(text));
  }
};

describe('the place file of a build', () => {
  it('is written once both checkouts stand there, and names the one that does not', async () => {
    await using temp = await tempFolder('pob-place-');
    const [pob1, pob2] = [join(temp.path, 'pob1'), join(temp.path, 'pob2')];
    await plant(pob1);

    expect(await writePobPlace(temp.path, temp.path)).toEqual({
      ok: false,
      error: `no Path of Building in ${pob2}`,
    });
    expect(await readPobPlace(temp.path, createDisk())).toMatchObject({
      error: 'this copy has no Path of Building: pob-place.json is missing',
    });

    await plant(pob2);
    const place = { poe1: { dir: pob1, commit: COMMIT }, poe2: { dir: pob2, commit: COMMIT } };
    expect(await writePobPlace(temp.path, temp.path)).toEqual({ ok: true, value: place });
  });
});
