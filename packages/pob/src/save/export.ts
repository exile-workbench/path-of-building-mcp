// A held build as an export code (S43 R32): the code itself while an answer can hold it, else a file beside at most 49 others.
import { win32 } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import type { PobBuild } from '../builds/build.ts';
import { ordinal } from '../builds/build-id.ts';
import { refuse } from '../commands/command.ts';
import { reasonOf, removeIfPossible } from '../files/json-file.ts';
import { patiently, pathKey, writeWhole } from './records.ts';
import type { ExportDeps } from './types.ts';

/** R32: how many exports the folder keeps. */
export const MAX_EXPORTS = 50;

const EXPORT_FILE = /^b[0-9a-f]{12}\.txt$/u;

/** What PoB's own export gives for a text: zlib, then base64 with `-` and `_` and its `=` (`P2:Classes/ImportTab.lua:136`). */
export const encodeExportCode = (xml: string): string =>
  deflateSync(Buffer.from(xml)).toString('base64').replaceAll('+', '-').replaceAll('/', '_');

export type Exported = { readonly length: number } & (
  | { readonly kind: 'code'; readonly code: string }
  | {
      readonly kind: 'file';
      readonly path: string;
      /** Why older exports are still there, null when at most 50 stand in the folder. */
      readonly notCleared: string | null;
    }
);

// `kept` was written now. It stays whatever the clock says.
const removeOldest = async (
  { files }: ExportDeps,
  dir: string,
  kept: string,
): Promise<string | null> => {
  const names = (await files.listNames(dir)).filter(
    (name) => EXPORT_FILE.test(name) && name !== kept,
  );
  const over = names.length + 1 - MAX_EXPORTS;
  if (over <= 0) {
    return null;
  }
  const stamped = await Promise.all(
    names.map(async (name) => ({
      name,
      atMs: (await files.fileStamp(win32.join(dir, name))).modifiedAtMs,
    })),
  );
  const oldest = stamped
    .toSorted((a, b) => (a.atMs === b.atMs ? ordinal(a.name, b.name) : a.atMs - b.atMs))
    .slice(0, over);
  const stays = await Promise.all(
    oldest.map(async ({ name }) => removeIfPossible(files, win32.join(dir, name))),
  );
  return stays.find((why) => why !== null) ?? null;
};

const cleared = async (deps: ExportDeps, dir: string, kept: string): Promise<string | null> => {
  try {
    return await removeOldest(deps, dir, kept);
  } catch (error) {
    return reasonOf(error);
  }
};

const written = async (
  deps: ExportDeps,
  id: string,
  code: string,
): Promise<Extract<Exported, { readonly kind: 'file' }>> => {
  const { files, dataDir, wait } = deps;
  const dir = win32.join(dataDir, 'pob', 'exports');
  const name = `${id}.txt`;
  const path = win32.join(dir, name);
  const temp = `${path}.tmp`;
  return deps.inTurn(pathKey(dir), async () => {
    await files.makeDir(dir);
    try {
      await writeWhole(files, temp, Buffer.from(code));
      await patiently(wait, async () => files.replaceFile(temp, path));
    } catch (error) {
      await removeIfPossible(files, temp);
      throw error;
    }
    const notCleared = await cleared(deps, dir, name);
    return { kind: 'file', length: code.length, path, notCleared };
  });
};

/** The code of the held text as it stands. Nothing leaves this PC. */
export const exportBuild = async (
  { id, xml }: Pick<PobBuild, 'id' | 'xml'>,
  deps: ExportDeps,
): Promise<Result<Exported, Refusal>> => {
  const code = encodeExportCode(xml);
  if (code.length <= TEXT_LIMIT) {
    return { ok: true, value: { kind: 'code', length: code.length, code } };
  }
  try {
    return { ok: true, value: await written(deps, id, code) };
  } catch (error) {
    return refuse(
      'save-failed',
      `Build ${id} was not exported: its code has ${String(code.length)} characters, too many for an answer, and the file for it could not be written: ${reasonOf(error)}.`,
    );
  }
};
