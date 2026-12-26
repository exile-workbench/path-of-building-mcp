// @layer module. S41 R12, AC31: who may name PoB's quick calculator, read off every source file of this package on the disk.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUICK_KINDS } from '../src/engine/quick-kinds.ts';

type Source = { readonly path: string; readonly text: string };

const SRC = join(import.meta.dirname, '../src');
/** The one exemption: the weights of a trade query (S42). */
const WEIGHTS = 'engine/lua/weights.lua';

const RULE =
  'S41 R12: every row is a fresh load and a full rebuild. Only engine/lua/weights.lua may call the quick calculator, and nothing of its result is a row, a ranking or a printed gain';

const sources = (): readonly Source[] =>
  readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /(?<!\.test)\.(?:ts|lua)$/u.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({
      path: relative(SRC, path).replaceAll('\\', '/'),
      text: readFileSync(path, 'utf8'),
    }));

/** What makes, compares, orders or prints a row. */
const ROW_CODE = /^(?:measure|compare)\/|^commands\/(?:try|rank|read-run|change)\.ts$/u;
/** The engine request, its file or its module by name. A plain word "weights" is the score's own. */
const WEIGHTS_READ = /['"`]weights['"`]|\/weights(?:\.ts|\.lua)?['"`]/u;

const findingsIn = (files: readonly Source[]): readonly string[] =>
  files.flatMap(({ path, text }) => [
    ...(path.endsWith('.lua') && path !== WEIGHTS && /get\w*Calculator/iu.test(text)
      ? [`${path} names the quick calculator. ${RULE}`]
      : []),
    ...(ROW_CODE.test(path) && WEIGHTS_READ.test(text)
      ? [`${path} reads a result of weights. ${RULE}`]
      : []),
  ]);

describe('the quick calculator', () => {
  it('is named by weights.lua alone and feeds no row', () => {
    const files = sources();
    expect(files.filter(({ path }) => path.endsWith('.lua')).length).toBeGreaterThan(3);
    expect(files.some(({ path }) => path === 'measure/measure.ts')).toBe(true);
    expect(QUICK_KINDS).toEqual({ poe1: [], poe2: [] });
    expect(findingsIn(files)).toEqual([]);
  });

  it('is found where it is planted', () => {
    const quick = 'local calc = calcs.getMiscCalculator(build)';
    const planted = [
      { path: WEIGHTS, text: quick },
      { path: 'engine/lua/try.lua', text: quick },
      { path: 'engine/lua/lists-tree.lua', text: 'build.calcsTab:GetMiscCalculator()' },
      { path: 'measure/measure.ts', text: "ask({ op: 'weights' })" },
      { path: 'commands/rank.ts', text: "import { weightsOf } from '../market/plan/weights.ts';" },
      { path: 'market/plan/weights.ts', text: "ask({ op: 'weights' })" },
    ];
    expect(findingsIn(planted)).toEqual([
      `engine/lua/try.lua names the quick calculator. ${RULE}`,
      `engine/lua/lists-tree.lua names the quick calculator. ${RULE}`,
      `measure/measure.ts reads a result of weights. ${RULE}`,
      `commands/rank.ts reads a result of weights. ${RULE}`,
    ]);
  });
});
