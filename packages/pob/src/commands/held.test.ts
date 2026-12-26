// @layer unit. S43 R1, R14, R52a, AC64: a `load` that waits for somebody outside the PC is a held run: an equal call joins it, `run` reads the rest. And what a character and a build of every form begin: their line.
import { flush } from '@exile-workbench/config/testing';
import type { AgentBuildSiteAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { mainSkill } from '../answers/answers.testkit.ts';
import { fakeDoors } from '../doors/doors.testkit.ts';
import { bench, twoGroups, twoSetsWorld, xmlOf } from './commands.testkit.ts';
import { CHARACTER, importing, NAME, ofCharacter } from './importing.testkit.ts';

const LINK = 'https://pobb.in/abc';

/** A bench whose build site answers when the test says so. */
const waitingSite = () => {
  const site = Promise.withResolvers<AgentBuildSiteAnswer>();
  const asked: string[] = [];
  const doors = {
    ...fakeDoors().port,
    buildSite: async ({ link }: { readonly link: string }) => {
      asked.push(link);
      return site.promise;
    },
  };
  const answer = (): void => {
    site.resolve({
      ...{ ok: true, site: 'pobbin', game: 'poe2', id: 'abc', code: xmlOf('poe2') },
      fetchedAt: '2026-12-14T08:00:00.000Z',
    });
  };
  return { ...bench({ doors }), asked, answer };
};

describe('a link whose site passes the wait', () => {
  it('answers a run_id, an equal call asks the site no second time, `run` answers the build', async () => {
    const t = waitingSite();
    const first = t.text('load', { link: LINK, wait_s: 10 });
    const second = t.text('load', { link: LINK, wait_s: 5 });
    await flush();
    await t.advance(10_000);

    for (const text of [await first, await second]) {
      expect(text).toContain('NOT FINISHED');
      expect(text).toContain('`run` with `run_id` r1 answers the rest');
    }
    expect(t.asked).toEqual([LINK]);

    t.answer();
    const done = await t.text('run', { run_id: 'r1' });
    expect(done).toMatch(/^Loaded build b[0-9a-f]{12} /u);
    expect(done).toContain('The site pobbin gave this build at 2026-12-14 08:00 UTC');
    expect(await t.text('builds', {})).toContain('from a link of pobbin');
  });

  it('answers the build at once when the site is quick, and a refusal in its own words', async () => {
    const quick = waitingSite();
    quick.answer();
    expect(await quick.text('load', { link: LINK })).toMatch(/^Loaded build/u);

    const gone = {
      ok: false,
      code: 'not-found',
      message: 'The site holds no such build.',
    } as const;
    const refused = bench({ doors: fakeDoors({ buildSite: [gone] }).port });
    expect(await refused.text('load', { link: LINK })).toMatch(/^not-found: The site holds no/u);
  });
});

describe('a call that passes the wait', () => {
  it('answers the finished steps with run_id, and an equal call asks GGG no second time', async () => {
    const t = importing();
    const first = t.text('load', { ...CHARACTER, wait_s: 10 });
    await flush();
    await t.advance(10_000);
    expect(await first).toMatch(/^NOT FINISHED: .*Done so far: GGG answered\./u);

    const second = t.text('load', { ...CHARACTER, wait_s: 45 });
    await flush();
    t.answer();
    const done = await second;
    expect(t.asked.filter(([door]) => door === 'character')).toHaveLength(1);
    expect(await t.text('run', { run_id: 'r1' })).toBe(done);
    expect(done).toMatch(/^Loaded build b[0-9a-f]{12} /u);
  });
});

describe('a character', () => {
  it('is told bare, the guess before the first number, with no earlier state to propose', async () => {
    const t = importing();
    t.answer();
    const text = await t.text('load', CHARACTER);
    const guess = text.indexOf('The main skill was guessed');
    expect(guess).toBeGreaterThan(0);
    expect(guess).toBeLessThan(text.indexOf('Life: '));
    expect(text).toContain('Not in this import, GGG does not say it:');
    expect(text).toContain('No earlier state: ');
    expect(text).not.toContain(NAME);
  });

  it('meets his saved file in one line and proposes its state as a second build', async () => {
    const t = importing();
    t.answer();
    const saved = await t.run('load', { xml: ofCharacter('saved') });
    const held = /b[0-9a-f]{12}/u.exec(saved.ok ? saved.text : '')?.[0] ?? '';
    const changed = await t.text('change', {
      build_id: held,
      changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Uber' }],
    });
    const earlier = /^New build (b[0-9a-f]{12})/u.exec(changed)?.[1] ?? 'none';

    const text = await t.text('load', CHARACTER);
    const [bare] = /b[0-9a-f]{12}/u.exec(text) ?? [];
    const second = /Two builds: (b[0-9a-f]{12}) is the character as it came, (b[0-9a-f]{12})/u.exec(
      text,
    );
    expect(second?.[1]).toBe(bare);
    expect(text).toContain(`from ${earlier}`);
    // The bare one stays the newest import: nobody named the proposal.
    const line = (await t.deps.lines.lineOf(earlier)) ?? '';
    expect(await t.deps.lines.earlier(line)).toMatchObject({ value: { id: earlier } });
  });

  it('is refused with no build held when its JSON is none, from a text and from a file', async () => {
    const t = importing();
    t.disk.files.set('C:\\Builds\\his.json', { text: '{"level": 1', modifiedAtMs: 1 });
    for (const args of [{ character_json: '{}', game: 'poe2' }, { file: 'C:\\Builds\\his.json' }]) {
      expect(await t.text('load', args)).toMatch(/^bad-import: .* No build is held/u);
    }
    expect(await t.text('builds', {})).toContain('No build is held');
  });
});

describe('S48 R29: the loaded character', () => {
  const { identity } = twoSetsWorld().state.facts;

  it('hands on the class, the main skill, the level, the league and the time of a `character` load, and no name in its build', async () => {
    const t = importing(fakeDoors(), twoGroups());
    t.answer();
    await t.text('load', CHARACTER);

    const builds = t.loaded.map(({ game, build }) => ({ game, ...build }));
    const [build] = builds;
    expect(builds).toEqual([
      {
        game: 'poe2',
        class: identity.ascendancy,
        mainSkill: 'Lightning Arrow',
        level: identity.level,
        league: 'Standard',
        loadedAtMs: build?.loadedAtMs,
      },
    ]);
    expect(build?.loadedAtMs).toBeGreaterThan(0);
    expect(JSON.stringify(builds)).not.toContain(NAME);
  });

  it('hands on the main skill the proposal carried from his earlier build', async () => {
    const t = importing(fakeDoors(), twoGroups());
    t.answer();
    const saved = await t.run('load', { xml: ofCharacter('saved') });
    const held = /b[0-9a-f]{12}/u.exec(saved.ok ? saved.text : '')?.[0] ?? '';
    const changes = [{ kind: 'main-skill', skill: '#1.2' }];
    expect(await t.text('change', { build_id: held, changes })).toMatch(/^New build/u);
    expect(t.loaded).toEqual([]);

    await t.text('load', CHARACTER);
    expect(t.loaded.map(({ build }) => build.mainSkill)).toEqual([
      'Lightning Arrow',
      'Lightning Rod',
    ]);
    expect(new Set(t.loaded.map(({ build }) => build.loadedAtMs)).size).toBe(1);
  });

  it("hands on GGG's name of the character and the code of the build it held, then the proposal's (R36)", async () => {
    const t = importing(fakeDoors(), twoGroups());
    t.answer();
    const saved = await t.run('load', { xml: ofCharacter('saved') });
    const held = /b[0-9a-f]{12}/u.exec(saved.ok ? saved.text : '')?.[0] ?? '';
    await t.text('change', { build_id: held, changes: [{ kind: 'main-skill', skill: '#1.2' }] });
    // GGG finds a name in any letter case: the answer says how it is spelled.
    await t.text('load', { ...CHARACTER, character: NAME.toLowerCase() });

    expect(t.loaded.map(({ name }) => name)).toEqual([NAME, NAME]);
    const { className } = identity;
    expect(t.loaded.map(({ baseClass }) => baseClass)).toEqual([className, className]);
    expect(JSON.stringify(t.requests)).not.toContain(NAME);
    const codes = t.loaded.map(({ code }) => code);
    expect(new Set(codes).size).toBe(2);
    for (const code of codes) {
      expect(await t.text('load', { code })).toMatch(/^Loaded build/u);
    }
  });

  it('names the class while unascended, and no skill where PoB measured none or only what explodes', async () => {
    const unascended = { identity: { ...identity, className: 'Witch', ascendancy: '' } };
    const bare = importing(fakeDoors(), { ...unascended, mainSkill: null });
    const explodes = importing(fakeDoors(), { mainSkill: mainSkill('From Headhunter') });
    for (const t of [bare, explodes]) {
      t.answer();
      await t.text('load', CHARACTER);
    }
    expect(bare.loaded).toMatchObject([{ build: { class: 'Witch', mainSkill: null } }]);
    expect(explodes.loaded).toMatchObject([
      { build: { class: identity.ascendancy, mainSkill: null } },
    ]);
  });

  it('hands on nothing for the JSON text of a character, another form, or a refusal', async () => {
    const doors = fakeDoors();
    const t = importing(doors);
    t.answer();
    const { signal } = new AbortController();
    const recorded = await doors.port.character({ name: NAME, game: 'poe2' }, signal);
    const body = recorded.ok && 'body' in recorded ? recorded.body : null;
    const json = { character_json: JSON.stringify(body), game: 'poe2' } as const;
    expect(await t.text('load', json)).toMatch(/^Loaded build/u);
    // It can be anybody's, and the held build says so.
    expect((await t.deps.builds.list()).map(({ source }) => source)).toEqual([
      { kind: 'import', given: 'json' },
    ]);
    await t.load();
    expect(await t.text('load', { character_json: '{}', game: 'poe2' })).toMatch(/^bad-import/u);
    expect(t.loaded).toEqual([]);
  });
});

describe('the forms of `load`', () => {
  it('are one a call, a game is never guessed and never asked twice', async () => {
    const t = bench();
    const refusals = [
      [{ ladder: 'Account/Name' }, 'does not say the game'],
      [{ character: NAME }, 'does not say the game'],
      [{ xml: xmlOf('poe2'), game: 'poe2' }, 'This form takes no `game`'],
      [{ link: LINK, character: NAME, game: 'poe2' }, ' 2 were given'],
      [{ character_json: '{}', fresh: true }, '`fresh` goes with `character` alone'],
      [{ ...CHARACTER, stage: 'Late' }, 'A character has no stages'],
    ] as const;
    for (const [args, words] of refusals) {
      const text = await t.text('load', args);
      expect(text).toMatch(/^bad-arguments: /u);
      expect(text).toContain(words);
    }
  });
});

describe('the line of a build', () => {
  it('holds what `load` and `change` made of it, and a line that cannot be kept stops no command', async () => {
    const t = bench();
    const id = await t.load();
    const changed = await t.text('change', {
      build_id: id,
      changes: [{ kind: 'config', option: 'enemyIsBoss', value: 'Uber' }],
    });
    const made = /^New build (b[0-9a-f]{12})/u.exec(changed)?.[1] ?? '';
    const line = (await t.deps.lines.lineOf(id)) ?? '';
    expect(await t.deps.lines.lineOf(made)).toBe(line);
    expect(await t.deps.lines.earlier(line)).toMatchObject({ value: { id: made, how: 'change' } });

    const full = bench();
    Object.assign(full.deps.lines, {
      join: async () => Promise.resolve({ ok: false, error: { code: 'too-many', message: '' } }),
    });
    expect(await full.text('load', { xml: xmlOf('poe2') })).toMatch(/^Loaded build/u);
    expect(full.logged).toContainEqual({ msg: 'pob.line-not-kept', reason: 'too-many' });
  });
});
