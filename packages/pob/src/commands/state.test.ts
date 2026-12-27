// @layer module. The command `state` and what each later import of the character has of it: over what-ifs, a restart and a removed build, never for another character.
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { gem, group } from '../answers/answers.testkit.ts';
import { fakeDoors } from '../doors/doors.testkit.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { callWith, playedLines, type Lines } from '../lines/lines.testkit.ts';
import { twoGroups } from './commands.testkit.ts';
import { filesOf } from './disk.testkit.ts';
import type { EngineRequest } from '../engine/protocol.ts';
import { CHARACTER, importing, ofCharacter } from './importing.testkit.ts';
import { createPob, type Pob } from './run.ts';
import { stateCommand } from './state.ts';
import { createStores } from './stores.ts';

type Bench = ReturnType<typeof importing>;

const LoadedSchema = z.object({ build_id: z.string(), use_build_id: z.string().nullable() });
const BOSS = { kind: 'config', option: 'enemyIsBoss', value: 'Uber' } as const;
const RODS = { kind: 'main-skill', skill: '#1.2' } as const;
const SHOCKED = { kind: 'config', option: 'conditionEnemyShocked', value: true } as const;

const answered = async (pob: Pob, command: string, args: unknown) => {
  const answer = PobRunAnswerSchema.parse(
    await pob.run(command, args, new AbortController().signal),
  );
  if (!answer.ok) {
    throw new Error(`${command}: ${answer.message}`);
  }
  return answer;
};
const loadedBy = async (pob: Pob) => {
  const { text, data } = await answered(pob, 'load', CHARACTER);
  const { build_id: bare, use_build_id: use } = LoadedSchema.parse(data);
  return { text, bare, use };
};
const changedBy = async (pob: Pob, id: string, changes: readonly object[]): Promise<string> => {
  const { data } = await answered(pob, 'change', { build_id: id, changes });
  return z.object({ build_id: z.string() }).parse(data).build_id;
};

const rigged = (): Bench => {
  const t = importing(fakeDoors(), twoGroups());
  t.answer();
  return t;
};
/** The daemon after a restart: nothing of the last one but the disk. */
const restarted = ({ deps, disk }: Bench): Pob => {
  const stores = createStores({
    ...{ files: filesOf(disk), dataDir: 'D:\\data', clock: deps.clock, log: deps.log },
    ...{ wait: async () => Promise.resolve(), buildsFolders: { poe1: null, poe2: null } },
  });
  return createPob({ ...deps, ...stores });
};

describe('the standing state of a character', () => {
  it('is in the second build of every load, over what was tried since, a removed build and a restart', async () => {
    const t = rigged();
    const { bare } = await loadedBy(t.pob);
    const right = await changedBy(t.pob, bare, [BOSS, RODS]);
    const set = await answered(t.pob, 'state', { build_id: bare, state_build_id: right });
    expect(set.text).toContain(`The standing state of the character of ${bare} is now that of`);
    expect(set.text).toContain('Main skill: Lightning Rod');
    expect(set.text).toContain('enemyIsBoss = Uber');
    // A choice made later is the earlier state of the line, and still not the standing one.
    await changedBy(t.pob, bare, [SHOCKED]);
    expect(t.disk.files.delete(`D:\\data\\pob\\builds\\${right}.json`)).toBe(true);
    const pob = restarted(t);
    t.becomes(ofCharacter('level 71'));

    const load = await loadedBy(pob);

    expect(load.bare).not.toBe(bare);
    const [first = '', ...rest] = load.text.split('\n');
    expect(first).toMatch(
      new RegExp(
        `^Loaded build ${load.bare} .* Use ${String(load.use)} and not ${load.bare}: .* that of ${right} `,
        'u',
      ),
    );
    expect(rest.slice(0, 3)).toEqual([
      `- Is the enemy a Boss? [enemyIsBoss]: now not set, then Uber, a forecast, only play decides it, from ${right}`,
      `- Main skill: now Lightning Arrow, then Lightning Rod, from ${right}`,
      `Nothing of the parts asked of ${right} stayed behind`,
    ]);
    // What the import lacks is in the second build, so it is not told as missing.
    expect(load.text).not.toContain('The main skill was guessed');
    expect(load.text).not.toContain(`The numbers of ${load.bare}`);
    expect(load.text).toContain(`The numbers of ${String(load.use)}, with the standing state.`);
    const { text } = await answered(pob, 'state', { build_id: load.bare });
    expect(text).toContain(`is that of ${right} "`);
    expect(text).toContain('enemyIsBoss = Uber');
  });

  it('goes to no other character, and is gone once it is cleared', async () => {
    const t = rigged();
    const { bare } = await loadedBy(t.pob);
    const right = await changedBy(t.pob, bare, [BOSS]);
    await answered(t.pob, 'state', { build_id: right, state_build_id: right });
    t.becomes(ofCharacter('alt', 'f'.repeat(40)));
    const alt = await loadedBy(t.pob);
    expect(alt.use).toBeNull();
    expect(alt.text).toContain('No earlier state: ');
    expect(await t.text('state', { build_id: alt.bare, state_build_id: right })).toContain(
      'a state of one character is never set for another',
    );
    expect(await t.text('state', { build_id: bare, clear: true })).toContain(
      `The character of ${bare} has no standing state now`,
    );
    t.becomes(ofCharacter('level 71'));
    const after = await loadedBy(t.pob);
    expect(after.use).toBeNull();
    expect(after.text).toContain(`a proposal, the same with the earlier state of ${right}`);
  });

  it('is what a load without one tells to set, and a refusal of the second build stands at the top', async () => {
    const t = rigged();
    const { bare, text } = await loadedBy(t.pob);
    expect(text).toContain('Then name that build with `state`');
    const right = await changedBy(t.pob, bare, [BOSS]);
    await answered(t.pob, 'state', { build_id: bare, state_build_id: right });
    t.becomes(ofCharacter('level 71'));
    t.breaks((request) => request.op === 'measure' && request.changes.length > 0);
    const load = await loadedBy(t.pob);
    expect(load.use).toBeNull();
    expect(load.text.split('\n')[1]).toMatch(
      /^WARNING: no build with the standing or the earlier state was made\. /u,
    );
  });
});

describe('the skill of the Squire', () => {
  const others = [{ skill: 'Tempest Bell', damage: 0 }];
  const chosen = { skill: 'Whirling Assault', damage: 900, others };
  const summons = {
    squire: { ...HIS_FACTS, skill: 'Whirling Assault' },
    skillGroups: [group([gem('Summon Squire')])],
  };
  const BELL = { kind: 'skill-choices', skill: 'Summon Squire', minion_skill: 'Tempest Bell' };

  it('goes over with the state, and the load tells of its own choice only where the state names none', async () => {
    const t = importing(fakeDoors(), summons, chosen);
    t.answer();
    const { bare, text } = await loadedBy(t.pob);
    const own = "The Squire's skill: this load does not say";
    expect(text).toContain(own);
    const right = await changedBy(t.pob, bare, [BOSS, BELL]);
    const set = await answered(t.pob, 'state', { build_id: bare, state_build_id: right });
    expect(set.text).toContain("The Squire's skill: Tempest Bell");
    t.becomes(ofCharacter('level 71'));

    const load = await loadedBy(t.pob);
    expect(load.text).toContain(
      `- The Squire's skill: now Whirling Assault, then Tempest Bell, from ${right}`,
    );
    expect(load.text).not.toContain(own);

    t.becomes(ofCharacter('level 72'));
    t.breaks(
      (request) =>
        request.op === 'measure' && request.changes.some(({ kind }) => kind === 'skill-choices'),
      'refused-by-pob',
    );
    const without = await loadedBy(t.pob);
    expect(without.use).not.toBeNull();
    expect(without.text).toContain("- The Squire's skill: it did not go over as Tempest Bell.");
    expect(without.text).toContain(own);
    expect(without.text).toContain(`The numbers in this row are of ${without.bare}`);
  });
});

describe('a load that is read before the build with the standing state is made', () => {
  const isChange = (request: EngineRequest): boolean =>
    request.op === 'measure' && request.changes.length > 0;
  /** A load whose second build is still being made when its wait is over. */
  const early = async (t: Bench) => {
    t.becomes(ofCharacter('level 71'));
    const { reached, go } = t.holds(isChange);
    const first = answered(t.pob, 'load', { ...CHARACTER, wait_s: 10 });
    await reached;
    await t.advance(10_000);
    return { ...(await first), go };
  };

  it('names no build to use yet, and `run` answers it', async () => {
    const t = rigged();
    const { bare } = await loadedBy(t.pob);
    const right = await changedBy(t.pob, bare, [BOSS]);
    await answered(t.pob, 'state', { build_id: bare, state_build_id: right });

    const { text, data, go } = await early(t);
    const [progress = '', loaded = ''] = text.split('\n');
    const runId = /`run_id` (r\d+) answers the rest/u.exec(progress)?.[1] ?? '';
    expect(progress).toMatch(/^NOT FINISHED: /u);
    expect(loaded).toMatch(
      /^Loaded build b[0-9a-f]{12} "[^"]*", the character as it came\. Do not use it yet: /u,
    );
    expect(loaded).toContain('the build with its standing state is not made yet');
    expect(loaded).toContain('`run` with the `run_id` above answers that build');
    expect(text).not.toContain('as `build_id` to the other commands');
    expect(data).toMatchObject({ ready: { use_build_id: null, is_standing_state_pending: true } });

    go();
    const done = await answered(t.pob, 'run', { run_id: runId });
    expect(done.text).toMatch(/^Loaded build .* Use b[0-9a-f]{12} and not /u);
    expect(done.data).toMatchObject({ is_standing_state_pending: false });
  });

  it('gives the build itself where no standing state is set', async () => {
    const t = rigged();
    const { bare } = await loadedBy(t.pob);
    await changedBy(t.pob, bare, [BOSS]);
    const { text, data } = await early(t);
    expect(text).toMatch(/\. Give b[0-9a-f]{12} as `build_id` to the other commands\n/u);
    expect(data).toMatchObject({ ready: { is_standing_state_pending: false } });
  });
});

const run = async (t: Lines, args: unknown): Promise<string> => {
  const answer = PobRunAnswerSchema.parse(await stateCommand.run(args, callWith(t)));
  return answer.ok ? answer.text : `${answer.code}: ${answer.message}\n${answer.hint ?? ''}`;
};

describe('state', () => {
  it('refuses a build that names no character, for no load gives it a state', async () => {
    const t = playedLines();
    const { id } = (await t.add('guide', 'code')).build;
    for (const args of [{ build_id: id }, { build_id: id, state_build_id: id }]) {
      const text = await run(t, args);
      expect(text).toMatch(/^bad-arguments: /u);
      expect(text).toContain(`Build ${id} is of no character of the game`);
    }
    expect(await t.states.get((await t.lines.lineOf(id)) ?? '')).toEqual({ kind: 'none' });
    // His saved file is one of his: PoB wrote into it who he is.
    const saved = (await t.add('saved', 'file', { character: 'a'.repeat(40) })).build.id;
    expect(await run(t, { build_id: saved, state_build_id: saved })).toContain(
      `The standing state of the character of ${saved} is now that of`,
    );
  });

  it('refuses what gives no state of this character', async () => {
    const t = playedLines();
    const his = (
      await t.add('his', 'import', { source: { kind: 'import' }, character: 'a'.repeat(40) })
    ).build.id;
    const other = (await t.add('other', 'code')).build.id;
    const poe1 = (await t.add('old', 'code', { game: 'poe1' })).build.id;
    const asked = async (state: string, more: object = {}) =>
      run(t, { build_id: his, state_build_id: state, ...more });
    expect(await run(t, { build_id: his })).toContain('No standing state is set');
    expect(await asked(his)).toContain('is a character as it came, it carries no state');
    expect(await asked(other)).toContain(
      `\`carry\` with \`build_id\` ${his} and \`from_build_id\` ${other}`,
    );
    expect(await asked(poe1)).toContain('no state goes from one game to the other');
    expect(await asked('b000000000000')).toContain('unknown-build');
    expect(await asked(other, { clear: true })).toContain('`clear` stands alone');
    const get: Lines['states']['get'] = async () =>
      Promise.resolve({ kind: 'broken', file: 'l1.state', reason: 'no state' });
    expect(await run({ ...t, states: { ...t.states, get } }, { build_id: his })).toMatch(
      /^file-unreadable: [\s\S]*`state` with `state_build_id` writes a new file/u,
    );
    expect(await t.states.get((await t.lines.lineOf(his)) ?? '')).toEqual({ kind: 'none' });
  });
});
