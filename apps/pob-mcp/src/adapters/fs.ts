// The disk calls of the MCP server's own: a file held for one process, and a log of bounded size. The commands' own disk calls are the package's.
import { appendFileSync, constants, renameSync, statSync } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Hold } from '../data-folder.ts';

/** libuv's UV_FS_O_EXLOCK: Windows shares the file with nobody, and lets it go however the process ends. Node names it nowhere. */
const EXCLUSIVE = 0x10_00_00_00;

const codeOf = (error: unknown): unknown =>
  error instanceof Error && 'code' in error ? error.code : null;

export const holdFile: Hold = async (path) => {
  await mkdir(dirname(path), { recursive: true });
  try {
    const held = await open(path, constants.O_RDWR | constants.O_CREAT | EXCLUSIVE);
    return async () => held.close();
  } catch (error) {
    if (codeOf(error) === 'EBUSY') {
      return null;
    }
    throw error;
  }
};

const sizeOf = (path: string): number => statSync(path, { throwIfNoEntry: false })?.size ?? 0;

/** Appends to a file of at most `maxBytes`: a full one becomes `<path>.old`, in place of the one before. */
export const appendTo = (path: string, maxBytes: number): ((text: string) => void) => {
  let size = sizeOf(path);
  return (text) => {
    const bytes = Buffer.byteLength(text);
    if (size > 0 && size + bytes > maxBytes) {
      renameSync(path, `${path}.old`);
      size = 0;
    }
    appendFileSync(path, text);
    size += bytes;
  };
};
