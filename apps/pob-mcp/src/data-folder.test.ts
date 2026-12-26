// @layer module. The folder one server holds of the data folder, on the real disk: a lock of Windows and the size of a log are facts of the file system alone.
import { join } from 'node:path';
import { tempFolder } from '@exile-workbench/config/testing';
import { createDisk } from '@exile-workbench/pob/disk';
import { describe, expect, it } from 'vitest';
import { appendTo, holdFile } from './adapters/fs.ts';
import { holdFolder } from './data-folder.ts';

type Held = Awaited<ReturnType<typeof holdFolder>>;
const dirOf = (held: Held): string => (held.ok ? held.value.dir : held.error);
const letGo = async (held: Held): Promise<void> => (held.ok ? held.value.release() : undefined);

describe('the folder a server works in', () => {
  it('is its own while it runs: a second server takes the next one, and a free one is taken again', async () => {
    await using temp = await tempFolder('pob-mcp-hold-');
    const first = await holdFolder(temp.path, holdFile);
    const second = await holdFolder(temp.path, holdFile);

    expect([dirOf(first), dirOf(second)]).toEqual([join(temp.path, '1'), join(temp.path, '2')]);
    await letGo(first);
    const third = await holdFolder(temp.path, holdFile);
    expect(dirOf(third)).toBe(join(temp.path, '1'));
    await Promise.all([letGo(second), letGo(third)]);
  });

  it('is none when every one is taken', async () => {
    expect(await holdFolder('C:\\d', async () => Promise.resolve(null))).toEqual({
      ok: false,
      error: 'every folder of C:\\d is in use by another server',
    });
  });

  it('that cannot be made is named with its flag and the reason, in one line', async () => {
    const refuse = async (): Promise<never> => Promise.reject(new Error('EPERM'));

    expect(await holdFolder('C:\\d', refuse)).toEqual({
      ok: false,
      error: '--data-dir: the folder C:\\d cannot be used: EPERM',
    });
  });
});

describe('the log', () => {
  it('keeps at most two files of its size, the newest lines among them', async () => {
    await using temp = await tempFolder('pob-mcp-log-');
    const path = join(temp.path, 'server.log');
    const append = appendTo(path, 20);
    for (const line of ['one', 'two', 'three', 'four', 'five', 'six', 'seven']) {
      append(`${line} 12\n`);
    }

    const textOf = (file: string): string => new TextDecoder().decode(createDisk().readNow(file));
    expect(textOf(path)).toBe('seven 12\n');
    expect(textOf(`${path}.old`)).toBe('five 12\nsix 12\n');
  });
});
