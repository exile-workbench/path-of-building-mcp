// What stands beside a program that runs Path of Building, put there by its build: the native packages its bundle loads by name, the engine's Lua files, and pob-place.json. Exports copyAddons, copyEngine, KOFFI, ENGINE_LUA, writePobPlace.
import { cpSync, existsSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import { createDisk } from '../src/host/disk.ts';
import { commitAt, POB_PLACE_FILE, type PobPlaceFile } from '../src/host/place.ts';

export type Addon = {
  readonly package: string;
  readonly from: string;
  /** Resolved from this addon's real folder instead of `from`: a native package another addon loads itself. */
  readonly via?: readonly string[];
  readonly to: string;
  readonly entries: readonly string[];
};

// koffi's loader finds its native package from node_modules/koffi/src/koffi/ (`require` and
// `../../../@koromix/koffi-<platform>`), so both sit in dist/node_modules.
export const KOFFI: readonly Addon[] = [
  {
    package: 'koffi',
    from: 'packages/pob',
    to: 'node_modules/koffi',
    entries: [
      'package.json',
      'LICENSE.txt',
      'index.js',
      'src/koffi/index.js',
      'src/koffi/src/static.js',
    ],
  },
  // Path of Building's own library is a 64-bit Windows one.
  {
    package: '@koromix/koffi-win32-x64',
    from: 'packages/pob',
    via: ['koffi'],
    to: 'node_modules/@koromix/koffi-win32-x64',
    entries: ['package.json', 'index.js', 'win32_x64/koffi.node'],
  },
] as const;

/** The engine child's Lua files, read beside pob-engine.mjs (child.ts). */
export const ENGINE_LUA: { readonly from: string; readonly to: string } = {
  from: 'packages/pob/src/engine/lua',
  to: 'lua',
} as const;

// A native package with no main (@duckdb/node-bindings-win32-x64) resolves through its package.json.
const resolveEntry = (base: string, name: string): string => {
  const require = createRequire(join(base, 'package.json'));
  try {
    return require.resolve(name);
  } catch {
    return require.resolve(`${name}/package.json`);
  }
};

/**
 * A package's real folder, resolved from `base`: from its resolved entry up to the package.json that
 * names it, so a package whose `exports` hides package.json (koffi) resolves too.
 */
const packageRoot = (base: string, name: string): string => {
  const entry = resolveEntry(base, name);
  for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (
      existsSync(manifest) &&
      z.object({ name: z.string() }).safeParse(createRequire(import.meta.url)(manifest)).data
        ?.name === name
    ) {
      return realpathSync(dir);
    }
  }
  throw new Error(`no package.json naming ${name} above ${entry}`);
};

type Copy = { readonly repo: string; readonly outDir: string };

export const copyAddons = ({ repo, outDir }: Copy, addons: readonly Addon[]): void => {
  for (const { package: name, from, via = [], to, entries } of addons) {
    const base = via.reduce((at, next) => packageRoot(at, next), join(repo, from));
    const root = packageRoot(base, name);
    for (const entry of entries) {
      cpSync(join(root, entry), join(outDir, to, entry), { recursive: true, dereference: true });
    }
  }
};

/** All that pob-engine.mjs needs beside it. */
export const copyEngine = (copy: Copy): void => {
  copyAddons(copy, KOFFI);
  const [from, to] = [join(copy.repo, ENGINE_LUA.from), join(copy.outDir, ENGINE_LUA.to)];
  cpSync(from, to, { recursive: true });
};

/** Which Path of Building checkouts a program of this build runs: those of `vendor`. With one missing nothing is written, and the answer says which. */
export const writePobPlace = async (
  outDir: string,
  vendor: string,
): Promise<Result<PobPlaceFile, string>> => {
  const placeOf = async (name: string): Promise<Result<PobPlaceFile[Game], string>> => {
    const dir = join(vendor, name);
    // The same reading as the running program's: what the build writes is what it compares with.
    const commit = existsSync(join(dir, 'runtime', 'lua51.dll'))
      ? await commitAt(dir, createDisk())
      : null;
    return commit === null
      ? { ok: false, error: `no Path of Building in ${dir}` }
      : { ok: true, value: { dir, commit } };
  };
  const [poe1, poe2] = await Promise.all([placeOf('pob1'), placeOf('pob2')]);
  if (!poe1.ok) {
    return poe1;
  }
  if (!poe2.ok) {
    return poe2;
  }
  const place = { poe1: poe1.value, poe2: poe2.value };
  writeFileSync(join(outDir, POB_PLACE_FILE), `${JSON.stringify(place, null, 2)}\n`);
  return { ok: true, value: place };
};
