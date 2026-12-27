// @layer unit. The command list and its schemas, refusals that name the right value, two callers, a file that changed, a disk that fails.
import { describe, expect, it } from 'vitest';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { rig } from '../engine/fake-process.testkit.ts';
import { POB_COMMANDS } from './registry.ts';
import { bench, xmlOf } from './commands.testkit.ts';

const FILE = 'C:\\Builds\\My bow.xml';

const withFile = async () => {
  const t = bench();
  t.disk.files.set(FILE, { text: xmlOf('poe2'), modifiedAtMs: 1000 });
  const loaded = await t.run('load', { file: FILE });
  const id = /b[0-9a-f]{12}/u.exec(loaded.ok ? loaded.text : '')?.[0] ?? '';
  return { ...t, id };
};

/** Every name of a key anywhere in a JSON value. */
const keysIn = (value: unknown): readonly string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysIn(inner)])
    : [];

describe('the command list', () => {
  it('gives each command a purpose and a schema the command line can read', () => {
    expect(POB_COMMANDS.map(({ name }) => name)).toEqual([
      'load',
      'builds',
      'stats',
      'why',
      'show',
      'check-config',
      'try',
      'rank',
      'plan',
      'upgrades',
      'search',
      'outfit',
      'listing',
      'price',
      'run',
      'change',
      'compare',
      'defence',
      'carry',
      'guide',
      'state',
      'characters',
      'save',
      'export',
    ]);
    for (const { name, purpose, args } of POB_COMMANDS) {
      const properties: unknown = args['properties'];
      const names = Object.keys(
        typeof properties === 'object' && properties !== null ? properties : {},
      );
      expect(purpose.split(/[.:] /u).length, name).toBeGreaterThan(1);
      expect(args, name).toMatchObject({ type: 'object', additionalProperties: false });
      expect(keysIn(args), name).not.toContain('$ref');
      expect(
        names.filter((each) => ['json', 'args', 'help'].includes(each)),
        name,
      ).toEqual([]);
    }
    expect(POB_COMMANDS[0]?.args).toMatchObject({
      properties: { file: { type: 'string', format: 'path' } },
    });
  });

  it('is the one `commands` answers', () => {
    expect(bench().pob.commands()).toBe(POB_COMMANDS);
  });
});

describe('run', () => {
  it('refuses an unknown build and lists the held ones', async () => {
    const t = bench();
    const hint: unknown = expect.stringContaining('`load`');
    const empty = { ok: false, code: 'unknown-build', hint };
    expect(await t.run('stats', { build_id: 'b000000000000' })).toMatchObject(empty);
    const [one, two] = [await t.load('one'), await t.load('two')];
    for (const args of [{}, { build_id: 'b000000000000' }, { build_id: 7 }]) {
      for (const command of ['stats', 'check-config']) {
        const told = await t.text(command, args);
        expect(told).toMatch(/^unknown-build: /u);
        expect(told).toContain(`${two} "level 88 Deadeye, Lightning Arrow"; ${one}`);
      }
    }
    expect(await t.text('show', { part: 'items' })).toMatch(/^unknown-build: .*`build_id`/u);
  });

  it('says that the file changed since the load', async () => {
    const t = await withFile();
    const answers = async (id: string): Promise<readonly string[]> =>
      Promise.all([
        t.text('stats', { build_id: id }),
        t.text('stats', { build_id: id, names: ['Life'] }),
        t.text('show', { build_id: id, part: 'stages' }),
        t.text('check-config', { build_id: id }),
        t.text('change', {
          build_id: id,
          changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Uber' }],
        }),
        t.text('builds', {}),
      ]);
    for (const text of await answers(t.id)) {
      expect(text).not.toContain('WARNING');
    }
    t.disk.files.set(FILE, { text: xmlOf('poe2'), modifiedAtMs: 2000 });
    const changed = await t.text('change', {
      build_id: t.id,
      changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Boss' }],
    });
    const child = /New build (b[0-9a-f]{12})/u.exec(changed)?.[1] ?? '';
    for (const text of [...(await answers(t.id)), ...(await answers(child))]) {
      expect(text).toMatch(/WARNING: (?:the|that) file .*changed/u);
    }
    expect(await t.text('load', { file: FILE })).not.toContain('WARNING');
    expect(await t.text('stats', { build_id: t.id })).not.toContain('WARNING');
  });

  it('says that a file that is gone is not known to be the same', async () => {
    const t = await withFile();
    t.disk.files.delete(FILE);
    const text = await t.text('stats', { build_id: t.id });
    expect(text).toContain(
      `WARNING: whether the file ${FILE} changed after this build was read is not known, the disk answered ENOENT`,
    );
    expect(text).toContain('Life');
  });

  it('answers a removed build as not held, and the other one on', async () => {
    const t = bench();
    const [one, two] = [await t.load('one'), await t.load('two')];
    t.disk.files.delete(`D:\\data\\pob\\builds\\${one}.json`);
    expect(await t.text('stats', { build_id: one })).toMatch(
      /^file-unreadable: .*cannot be read: ENOENT/u,
    );
    expect(await t.text('stats', { build_id: two })).toContain(two);
  });

  it('calls a disk that fails by its name and never an unknown build', async () => {
    const t = bench();
    const id = await t.load();
    t.disk.broken = 'EBUSY';
    for (const [command, args] of [
      ['stats', { build_id: id }],
      ['load', { xml: xmlOf('poe2', 'two') }],
    ] as const) {
      expect(await t.text(command, args)).toMatch(/^file-unreadable: .*EBUSY/u);
    }
    const cold = bench();
    cold.disk.broken = 'EACCES';
    expect(await cold.text('builds', {})).toMatch(/^file-unreadable: .*EACCES/u);
    expect(await cold.text('stats', {})).toMatch(/^file-unreadable: .*EACCES/u);
    expect(cold.pob.state().builds).toBeNull();
    cold.disk.broken = null;
    expect(await cold.text('builds', {})).toContain('No build is held');
  });

  it('gives two callers of one build their own answers', async () => {
    const t = bench();
    const id = await t.load();
    const [uber, boss, plain] = await Promise.all([
      t.text('change', {
        build_id: id,
        changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Uber' }],
      }),
      t.text('change', {
        build_id: id,
        changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Boss' }],
      }),
      t.text('stats', { build_id: id }),
    ]);
    const made = [uber, boss].map((text) => /New build (b[0-9a-f]{12})/u.exec(text)?.[1]);
    expect(new Set([...made, id]).size).toBe(3);
    expect(plain).toContain(`Build: ${id}`);
    expect(t.pob.state().builds).toMatchObject({ held: 3, broken: [] });
  });

  it('names the build and the last lines of PoB when its engine died twice', async () => {
    const engine = rig();
    const t = bench({ engines: engine.engines });
    const loading = t.run('load', { xml: xmlOf('poe2') });
    for (const n of [1, 2]) {
      await engine.advance(0);
      engine.nth(n).print(`line of process ${String(n)}`);
      engine.nth(n).exit(1);
    }
    const message: unknown = expect.stringMatching(
      /^Build b[0-9a-f]{12} was not measured\. .*died twice/u,
    );
    expect(await loading).toEqual({
      ok: false,
      code: 'engine-died',
      message,
      hint: 'the last lines PoB printed: line of process 2',
    });
    expect(await t.text('builds', {})).toContain('No build is held');
  });

  it.each([
    ['off', 'off', 'the program is stopping'],
    ['busy', 'busy', '16 requests wait for this engine already'],
    ['engine-timeout', 'engine-timeout', 'a request got no answer within 60 s'],
    ['bug', 'engine-died', 'serve.lua:3: attempt to index a nil value\nstack traceback'],
    ['refused-by-pob', 'bad-build', 'no such class'],
  ] as const)('turns the engine answer %s into %s', async (code, told, message) => {
    const t = bench({
      before: async () => Promise.resolve({ ok: false, code, message, printed: [] }),
    });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text.startsWith(`${told}: `), text).toBe(true);
    expect(text).toContain(message.split('\n')[0]);
    expect(text).not.toContain('traceback');
  });

  it('refuses a wrong command or argument and names the right ones', async () => {
    const t = bench();
    const id = await t.load();
    expect(await t.text('lode', {})).toBe(
      'unknown-command: There is no command "lode".\nhint: the commands: load, builds, stats, why, show, check-config, try, rank, plan, upgrades, search, outfit, listing, price, run, change, compare, defence, carry, guide, state, characters, save, export',
    );
    expect(await t.text('stats', { build_id: id, name: ['Life'] })).toMatch(
      /^bad-arguments: .*"name"[\s\S]*`stats` takes: build_id, names, game_values$/u,
    );
    expect(await t.text('show', { build_id: id, part: 'gems' })).toMatch(
      /^bad-arguments: .*`part` is .*, it takes one of .*"items", "skills"/u,
    );
    expect(
      await t.text('change', { build_id: id, changes: [{ kind: 'jewel', name: 'Fireball' }] }),
    ).toMatch(/^bad-arguments: .*one of item, .*, stage, sets/u);
  });

  it('rejects with the reason of a caller that is gone', async () => {
    const t = bench();
    const gone = new AbortController();
    gone.abort(new Error('the caller left'));
    await expect(t.run('load', { xml: xmlOf('poe2') }, gone.signal)).rejects.toThrow(
      'the caller left',
    );
  });

  it('lists 200 builds in pages of whole rows', async () => {
    const t = bench();
    const first = await t.load('the first');
    for (let i = 0; i < 200; i += 1) {
      await t.load(`build ${String(i)}`);
    }
    expect(await t.text('stats', { build_id: first })).toMatch(/^unknown-build: /u);
    const pages = await Promise.all([1, 2, 3].map(async (page) => t.text('builds', { page })));
    const ids = pages.slice(0, 2).flatMap((page) => page.match(/^- b[0-9a-f]{12} /gmu) ?? []);
    expect(new Set(ids).size).toBe(200);
    expect(pages.every((page) => page.length <= TEXT_LIMIT)).toBe(true);
    expect(pages[0]).toContain('Page 1 of 2');
    expect(pages[0]).toContain('`page` 2 shows the next ones');
    expect(pages[2]).toMatch(/^bad-arguments: .*no page 3[\s\S]*`page` 1 to 2$/u);
  });
});
