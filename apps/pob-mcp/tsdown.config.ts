// The build of the MCP server: dist/ with the server, the engine child, the engine's Lua files, koffi and the place of Path of Building. It needs Node and the two Path of Building submodules, no other build of the repository.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyEngine, writePobPlace } from '@exile-workbench/pob/build';
import { defineConfig } from 'tsdown';
import { z } from 'zod';

const repoRoot = (): string => fileURLToPath(new URL('../../', import.meta.url));

// S38 R4: the product's one version, the root package.json's.
const version = (): string =>
  z.object({ version: z.string() }).parse(createRequire(import.meta.url)('../../package.json'))
    .version;

const fillBeside = async (outDir: string): Promise<void> => {
  const repo = repoRoot();
  copyEngine({ repo, outDir });
  const place = await writePobPlace(outDir, join(repo, 'vendor'));
  if (!place.ok) {
    throw new Error(`${place.error}. Fix: git submodule update --init vendor/pob1 vendor/pob2`);
  }
};

const isKoffi = (id: string): boolean => id === 'koffi' || id.startsWith('koffi/');

export default defineConfig({
  entry: {
    'path-of-building-mcp': 'src/main.ts',
    'pob-engine': '../../packages/pob/src/engine/child.ts',
  },
  outDir: 'dist',
  format: 'esm',
  platform: 'node',
  target: 'node24',
  fixedExtension: true,
  clean: true,
  dts: false,
  deps: {
    neverBundle: ['koffi'],
    alwaysBundle: (id: string) => !isKoffi(id),
    onlyBundle: false,
    onlyImport: ['koffi'],
  },
  define: { POB_MCP_VERSION: JSON.stringify(version()) },
  hooks: (hooks) => {
    hooks.hook('build:done', async (ctx) => {
      await fillBeside(ctx.options.outDir);
    });
  },
});
