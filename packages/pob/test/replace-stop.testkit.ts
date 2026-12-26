// One replace, or the start after one, in a process of its own that ends itself right before its how many-th disk call. Run as `node replace-stop.testkit.ts <root> <replace|start> <call>`; each call is printed before it is made. Test code only.
import { writeSync } from 'node:fs';
import { win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createChains } from '../src/files/chains.ts';
import { realDisk } from './real-disk.testkit.ts';
import { sha256Of } from '../src/save/records.ts';
import { createSaver, type ReplacingText, type Saver } from '../src/save/replace.ts';

export const OLD = '<PathOfBuilding>the old one</PathOfBuilding>';
export const NEW = '<PathOfBuilding>the new one, and longer</PathOfBuilding>';
/** 14.12.2026, 05:22:07 UTC. */
const NOW_MS = 1_797_225_727_000;
const bytes = (text: string): Uint8Array => Buffer.from(text);

/** His folder of builds, and the file that is replaced in it. */
export const folderOf = (root: string): string => win32.join(root, 'Builds of Björn');
export const targetIn = (root: string): string => win32.join(folderOf(root), 'Frost orb, ö.xml');
export const dataIn = (root: string): string => win32.join(root, 'data');

export const replacing = (): ReplacingText => ({
  bytes: bytes(NEW),
  for: { buildId: 'b0123456789ab', ownerWords: 'yes, replace it' },
  seenHash: sha256Of(bytes(OLD)),
});

/** A saver as a start of the daemon has it, over the real files under `root`. */
export const saverIn = (root: string, before?: (call: string) => void): Saver =>
  createSaver({
    files: realDisk([root], before).files,
    dataDir: dataIn(root),
    clock: { nowMs: () => NOW_MS },
    wait: async () => Promise.resolve(),
    inTurn: createChains().inTurn,
  });

const run = async (root: string, work: string, stopAt: number): Promise<void> => {
  let call = 0;
  const saver = saverIn(root, (line) => {
    if (call === stopAt) {
      process.kill(process.pid, 'SIGKILL');
    }
    call += 1;
    writeSync(1, `${line}\n`);
  });
  await (work === 'start' ? saver.finishPending() : saver.replace(targetIn(root), replacing()));
};

const [, script = '', root = '', work = '', stopAt = ''] = process.argv;
if (import.meta.url === pathToFileURL(script).href) {
  await run(root, work, Number(stopAt));
}
