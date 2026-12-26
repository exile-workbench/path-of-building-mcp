// @layer module. Why a host has no Path of Building, over folders planted as a build leaves them: no place, reference builds that are not whole, checkouts that moved. The opened one is tested through the daemon's module.
import { dirname, join } from 'node:path';
import { fakeClock, tempFolder } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { bench } from '../commands/commands.testkit.ts';
import { createPob } from '../commands/run.ts';
import { createDisk } from './disk.ts';
import { openPob } from './open.ts';
import { POB_PLACE_FILE } from './place.ts';

const REFERENCE = join(import.meta.dirname, '../engine/lua/reference');
const BUILT = { poe1: '1'.repeat(40), poe2: '2'.repeat(40) } as const;

const plant = async (file: string, text: string | Uint8Array): Promise<void> => {
  const disk = createDisk();
  await disk.makeDir(dirname(file));
  await disk.writeBytes(file, Buffer.from(text));
};

/** A folder as a build leaves it. `now` = the commit each checkout stands on. */
const plantBin = async (dir: string, now: Readonly<Record<'poe1' | 'poe2', string>>) => {
  for (const file of ['poe1.json', 'poe1.xml', 'poe2.json', 'poe2.xml']) {
    const held = createDisk().readNow(join(REFERENCE, file));
    await plant(join(dir, 'lua', 'reference', file), held);
  }
  const versions = 'liveTargetVersion = "3_0"\ntreeVersionList = { "3_25" }\n';
  const manifest = '<PoBVersion><Version number="2.0.0" /></PoBVersion>';
  for (const game of ['poe1', 'poe2'] as const) {
    await plant(join(dir, game, 'runtime', 'lua51.dll'), 'MZ');
    await plant(join(dir, game, 'src', 'GameVersions.lua'), versions);
    await plant(join(dir, game, 'manifest.xml'), manifest);
    await plant(join(dir, game, '.git', 'HEAD'), now[game]);
  }
  const place = {
    poe1: { dir: 'poe1', commit: BUILT.poe1 },
    poe2: { dir: 'poe2', commit: BUILT.poe2 },
  };
  await plant(join(dir, POB_PLACE_FILE), JSON.stringify(place));
};

const opened = async (binDir: string, create?: typeof createPob) => {
  const { doors, market, characterLoading } = bench().deps;
  const { clock } = fakeClock();
  const warned: object[] = [];
  const log = (fields: object): void => {
    warned.push(fields);
  };
  const result = await openPob({
    ...{ program: 'Tool', binDir, dataDir: join(binDir, 'data'), doors, market, characterLoading },
    buildsFolder: { poe1: '', poe2: '' },
    machine: {
      logicalProcessors: 1,
      freeBytes: () => 0,
      gameRunning: () => false,
      onGameChange: () => () => undefined,
      maxEngines: () => 1,
    },
    clock: {
      nowMs: () => 0,
      monoMs: clock.now,
      setTimer: clock.setTimer,
      sleep: async () => Promise.resolve(),
      runId: () => '0'.repeat(32),
    },
    logger: { info: log, warn: log, error: log },
    ...(create === undefined ? {} : { create }),
  });
  return { result, warned };
};

describe("a checkout without the trade site's lines", () => {
  it('is named by its game', async () => {
    await using dir = await tempFolder('pob-open-');
    await plantBin(dir.path, BUILT);
    const asked: (() => unknown)[] = [];
    await opened(dir.path, (deps) => {
      asked.push(() => deps.market.siteStats('poe2'));
      return createPob(deps);
    });

    expect(asked[0]).toThrow('src/Data/TradeSiteStats.lua of poe2 cannot be read');
  });
});

describe('a host without Path of Building', () => {
  it('says that its build named none', async () => {
    await using dir = await tempFolder('pob-open-');

    expect((await opened(dir.path)).result).toEqual({
      ok: false,
      error: 'this copy has no Path of Building: pob-place.json is missing',
    });
  });

  it('says that the builds the engines prove themselves on are not whole', async () => {
    await using dir = await tempFolder('pob-open-');
    await plantBin(dir.path, BUILT);
    await plant(join(dir.path, 'lua', 'reference', 'poe2.json'), '{');
    const { result } = await opened(dir.path);

    expect(result.ok ? '' : result.error).toMatch(/prove themselves on are not whole/u);
  });

  it('with one checkout moved is off for that game alone, with both for good', async () => {
    await using one = await tempFolder('pob-open-');
    await using both = await tempFolder('pob-open-');
    await plantBin(one.path, { ...BUILT, poe2: '3'.repeat(40) });
    await plantBin(both.path, { poe1: '3'.repeat(40), poe2: '3'.repeat(40) });
    const half = await opened(one.path);
    const { result } = await opened(both.path);

    expect(half.result.ok).toBe(true);
    expect(JSON.stringify(half.warned)).toMatch(/poe2 is not the one.*Build Tool again/u);
    expect(result.ok ? '' : result.error).toMatch(/of poe1 is not the one.*; .*of poe2 is not/u);
  });
});
