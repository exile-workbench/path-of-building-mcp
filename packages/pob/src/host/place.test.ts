// @layer unit. pob-place.json read over fake files: both checkouts and their versions, and why the module is off when a part is missing, with no folder in the words; and whether a checkout still stands on the commit of the build, read from git's files.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POB_PLACE_FILE, readPobPlace, whyMoved } from './place.ts';

const BIN = 'C:\\ew\\daemon';
const POB1 = 'C:\\private\\pob1';
const POB2 = 'C:\\private\\pob2';
const PLACE = {
  poe1: { dir: POB1, commit: '1'.repeat(40) },
  poe2: { dir: POB2, commit: '2'.repeat(40) },
} as const;

const checkout = (
  dir: string,
  { target, tree, version }: Readonly<Record<'target' | 'tree' | 'version', string>>,
) =>
  [
    [join(dir, 'runtime', 'lua51.dll'), 'MZ'],
    [
      join(dir, 'src', 'GameVersions.lua'),
      `liveTargetVersion = "${target}"\ntreeVersionList = { "${tree}" }\n`,
    ],
    [
      join(dir, 'manifest.xml'),
      `<?xml version="1.0"?><PoBVersion><Version number="${version}" /></PoBVersion>`,
    ],
  ] as const;

/** The files of a good place; `changed` replaces one, null takes it away. */
const filesWith = (
  changed: Readonly<Record<string, string | null>> = {},
): Parameters<typeof readPobPlace>[1] => {
  const good = [
    [join(BIN, POB_PLACE_FILE), JSON.stringify(PLACE)],
    ...checkout(POB1, { target: '3_0', tree: '3_25', version: '2.69.1' }),
    ...checkout(POB2, { target: '0_1', tree: '1_0', version: '0.25.0' }),
  ] as const;
  const files = new Map<string, string | null>([...good, ...Object.entries(changed)]);
  return {
    kind: async (path: string) =>
      Promise.resolve(typeof files.get(path) === 'string' ? 'file' : 'absent'),
    readBytes: async (path: string) =>
      Promise.resolve(new TextEncoder().encode(files.get(path) ?? '')),
  };
};

describe('the place of Path of Building', () => {
  it('names both folders and what each checkout serves', async () => {
    expect(await readPobPlace(BIN, filesWith())).toEqual({
      ok: true,
      value: {
        dirs: { poe1: POB1, poe2: POB2 },
        versions: {
          poe1: {
            game: 'poe1',
            pobVersion: '2.69.1',
            commit: '1'.repeat(40),
            targetVersion: '3_0',
            treeVersions: ['3_25'],
          },
          poe2: {
            game: 'poe2',
            pobVersion: '0.25.0',
            commit: '2'.repeat(40),
            targetVersion: '0_1',
            treeVersions: ['1_0'],
          },
        },
      },
    });
  });

  it('a folder named from the daemon is found from there', async () => {
    const own = JSON.stringify({
      ...PLACE,
      poe2: { ...PLACE.poe2, dir: '..\\..\\private\\pob2' },
    });

    const place = await readPobPlace(BIN, filesWith({ [join(BIN, POB_PLACE_FILE)]: own }));

    expect(place.ok && place.value.dirs).toEqual({ poe1: POB1, poe2: POB2 });
  });

  const nameless = JSON.stringify({ ...PLACE, poe1: { ...PLACE.poe1, dir: '' } });

  it.each([
    {
      what: 'no place file',
      path: join(BIN, POB_PLACE_FILE),
      text: null,
      why: /pob-place\.json is missing/u,
    },
    {
      what: 'a torn one',
      path: join(BIN, POB_PLACE_FILE),
      text: '{"poe1":',
      why: /does not name a folder/u,
    },
    {
      what: 'no folder name',
      path: join(BIN, POB_PLACE_FILE),
      text: nameless,
      why: /does not name a folder/u,
    },
    {
      what: 'no PoB there',
      path: join(POB2, 'runtime', 'lua51.dll'),
      text: null,
      why: /for poe2 has no runtime\\lua51/u,
    },
    {
      what: 'no versions',
      path: join(POB1, 'src', 'GameVersions.lua'),
      text: null,
      why: /for poe1 has no src\\Game/u,
    },
    {
      what: 'no manifest',
      path: join(POB1, 'manifest.xml'),
      text: null,
      why: /for poe1 has no manifest\.xml/u,
    },
    {
      what: 'a changed shape',
      path: join(POB1, 'src', 'GameVersions.lua'),
      text: 'return {}',
      why: /not as expected/u,
    },
  ] as const)('$what: the reason, with no folder in it', async ({ path, text, why }) => {
    const place = await readPobPlace(BIN, filesWith({ [path]: text }));
    const reason = place.ok ? '' : place.error;

    expect(reason).toMatch(why);
    expect(reason).not.toContain('private');
  });
});

describe('a checkout against the build', () => {
  const OLD = PLACE.poe1.commit;
  const NEW = '3'.repeat(40);
  const GIT = join(POB1, '.git');
  const place = {
    dirs: { poe1: POB1, poe2: POB2 },
    versions: {
      poe1: {
        game: 'poe1',
        pobVersion: '2.69.1',
        commit: OLD,
        targetVersion: '3_0',
        treeVersions: ['3_25'],
      },
      poe2: {
        game: 'poe2',
        pobVersion: '0.25.0',
        commit: PLACE.poe2.commit,
        targetVersion: '0_1',
        treeVersions: ['1_0'],
      },
    },
  } as const;
  const BRANCH = { [join(GIT, 'HEAD')]: 'ref: refs/heads/dev\n' } as const;

  it.each([
    {
      what: 'a submodule, its git folder named from its own',
      files: {
        [GIT]: 'gitdir: ../.git/modules/pob1\n',
        [join(POB1, '..', '.git', 'modules', 'pob1', 'HEAD')]: `${OLD}\n`,
      },
    },
    {
      what: 'a submodule of a worktree, its git folder absolute',
      files: {
        [GIT]: 'gitdir: D:/repo/.git/worktrees/x/modules/pob1\n',
        [join('D:\\repo', '.git', 'worktrees', 'x', 'modules', 'pob1', 'HEAD')]: `${OLD}\n`,
      },
    },
    { what: 'a clone on a commit', files: { [join(GIT, 'HEAD')]: `${OLD}\n` } },
    {
      what: 'a clone on a branch',
      files: { ...BRANCH, [join(GIT, 'refs', 'heads', 'dev')]: `${OLD}\n` },
    },
    {
      what: 'a clone on a packed branch',
      files: {
        ...BRANCH,
        [join(GIT, 'packed-refs')]:
          `# pack-refs with: peeled\n${NEW} refs/heads/dev-2\n${OLD} refs/heads/dev\n`,
      },
    },
  ])('$what: it stands where the build left it', async ({ files }) => {
    expect(await whyMoved('poe1', place, { files: filesWith(files), program: 'Tool' })).toBeNull();
  });

  it.each([
    { what: 'moved', files: { [join(GIT, 'HEAD')]: `${NEW}\n` }, now: 'it is at 3333333333 now' },
    { what: 'with no git folder', files: {}, now: 'its commit cannot be read' },
    { what: 'on a branch with no commit', files: BRANCH, now: 'its commit cannot be read' },
  ])('$what: the reason names the game, the commits and what to do, no folder', async (row) => {
    expect(await whyMoved('poe1', place, { files: filesWith(row.files), program: 'Tool' })).toBe(
      `the Path of Building of poe1 is not the one this copy was built with, commit 1111111111: ${row.now}. Build Tool again and restart it`,
    );
  });
});
