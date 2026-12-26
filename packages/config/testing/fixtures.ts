// tempFolder: a folder of a test's own. readFixture: the one disk reader for test fixtures (ADR-0008). It resolves from the repo root and refuses a path outside a fixtures/ folder. bundleReader: a built core bundle's own data, read by the tests that load the bundle.
import { readFileSync, realpathSync } from 'node:fs';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = (): string => realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));

/**
 * Whether `path` lies below `root`. Between two drives `relative` answers the whole path, which starts with no `..`.
 * @public the overlay's test harness uses it, outside knip's view.
 */
export const insideRoot = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};

// A fixtures folder must sit between the root and the file: "fixtures" as the file name itself does not count.
const underFixturesFolder = (root: string, path: string): boolean =>
  relative(root, path).split(sep).slice(0, -1).includes('fixtures');

const refuse = (repoRelPath: string, why: string): Error =>
  new Error(
    `readFixture refused "${repoRelPath}": ${why}. Fix: pass a repo-relative path to a file inside a fixtures/ folder.`,
  );

/** Reads a fixture as UTF-8 text, byte-exact (a BOM is kept, invalid UTF-8 throws). */
export const readFixture = (repoRelPath: string): string => {
  if (repoRelPath === '' || isAbsolute(repoRelPath) || /^[a-zA-Z]:/.test(repoRelPath)) {
    throw refuse(repoRelPath, 'not a repo-relative path');
  }
  const root = repoRoot();
  const resolved = resolve(root, repoRelPath);
  if (!insideRoot(root, resolved) || !underFixturesFolder(root, resolved)) {
    throw refuse(repoRelPath, 'outside a fixtures/ folder of the repo');
  }
  // A junction or symlink could point out of the folder: check again after resolving links.
  const real = realpathSync(resolved);
  if (!insideRoot(root, real) || !underFixturesFolder(root, real)) {
    throw refuse(repoRelPath, 'a link resolves outside a fixtures/ folder of the repo');
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(real));
};

/** Take it with `await using`, or call its `remove` after the last test of the file. */
export const tempFolder = async (prefix: string): ReturnType<typeof mkdtempDisposable> =>
  mkdtempDisposable(join(tmpdir(), prefix));

/** Reads a built bundle's data beside it, by the path the core asks for (`data/en/items.ndjson`). */
export const bundleReader =
  (bundleUrl: URL) =>
  (relPath: string): Uint8Array =>
    new Uint8Array(readFileSync(fileURLToPath(new URL(relPath, bundleUrl))));
