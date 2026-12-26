// @layer unit. S43 R11 to R13: the command `carry`, where it takes the state from, what it refuses, and the line its build joins.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { gem, group, mainSkill } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { callWith, playedLines, type Lines } from '../lines/lines.testkit.ts';
import { CARRY_PARTS } from '../lines/carry.ts';
import { carryHeld } from './carry.ts';

const skills = (main: 'Spark' | 'Arc'): Partial<BuildFacts> => ({
  mainSkill: mainSkill(main, { group: main === 'Arc' ? 1 : 2 }),
  skillGroups: [
    { ...group([gem('Arc')]), position: 1 },
    { ...group([gem('Spark')]), position: 2 },
  ],
});

const ArgsSchema = z.object({
  build_id: z.string(),
  from_build_id: z.string().optional(),
  parts: z.array(z.enum(CARRY_PARTS)).optional(),
});

/** With the maker of the test: the real one asks more of an engine than this bench plays. */
const run = async (t: Lines, args: unknown): Promise<string> => {
  const { build_id: id, from_build_id: from, parts } = ArgsSchema.parse(args);
  const done = await carryHeld({ id, from, parts }, t.make, callWith(t));
  return done.ok ? done.value.text : `${done.error.code}: ${done.error.message}`;
};

describe('carry', () => {
  it('takes the earlier state of the line, and its build is the next earlier state', async () => {
    const t = playedLines({ after: { mainSkill: mainSkill('Spark', { group: 2 }) } });
    const earlier = await t.add('saved', 'file', { facts: skills('Spark') });
    const { id } = earlier.build;
    const now = await t.add('fresh', 'import', { facts: skills('Arc'), from: id });
    const text = await run(t, { build_id: now.build.id });
    const made = /^New build (b[0-9a-f]{12}) "the fresh, carried"/u.exec(text)?.[1] ?? '';
    expect(text).toContain(`\n- Main skill: now Arc, then Spark, from ${id}\n`);
    expect(text.indexOf(`The numbers of ${made}`)).toBeGreaterThan(
      text.indexOf(`The numbers of ${now.build.id}`),
    );
    const line = (await t.lines.lineOf(made)) ?? '';
    expect(line).toBe(await t.lines.lineOf(id));
    expect(await t.lines.earlier(line)).toMatchObject({ value: { id: made, how: 'carry' } });
  });

  it('takes the build that is named, and only the parts that are asked', async () => {
    const t = playedLines();
    const other = await t.add('other', 'code', { facts: skills('Spark') });
    const now = await t.add('fresh', 'import', { facts: skills('Arc') });
    const ask = { build_id: now.build.id, from_build_id: other.build.id };
    expect(await run(t, { ...ask, parts: ['flasks'] })).toMatch(
      /^Nothing went over to b[0-9a-f]{12}, no new build was made/u,
    );
    expect(t.tried).toEqual([]);
    await run(t, { ...ask, parts: ['main-skill'] });
    expect(t.tried).toEqual([['main-skill']]);
  });

  it('refuses what gives no state, with the reason', async () => {
    const t = playedLines();
    const alone = await t.add('alone', 'import');
    const build = { build_id: alone.build.id };
    expect(await run(t, build)).toContain('bad-arguments: The line of build');
    expect(await run(t, { ...build, from_build_id: alone.build.id })).toContain(
      'names the same build as `build_id`',
    );
    const own = await t.add('own', 'file');
    expect(await run(t, { build_id: own.build.id })).toContain('is itself the earlier state');
    const other = await t.add('other', 'code', { game: 'poe1' });
    expect(await run(t, { ...build, from_build_id: other.build.id })).toContain(
      'no state goes from one game to the other',
    );
    expect(await run(t, { ...build, from_build_id: 'b000000000000' })).toContain('unknown-build');
    const unread: Lines['lines'] = {
      ...t.lines,
      earlier: async () => Promise.resolve({ kind: 'broken', file: 'l1.json', reason: 'no line' }),
    };
    const lineOf = t.lines.lineOf;
    expect(await run({ ...t, lines: { ...unread, lineOf } }, build)).toContain(
      'file-unreadable: The earlier state of build',
    );
    expect(t.tried).toEqual([]);
  });

  it('answers the refusal of an engine that failed and leaves no build', async () => {
    const t = playedLines();
    const other = await t.add('other', 'code', { facts: skills('Spark') });
    const now = await t.add('fresh', 'import', { facts: skills('Arc') });
    const make: Lines['make'] = async () =>
      Promise.resolve({ ok: false, error: { code: 'engine-timeout', message: 'over 60 s' } });
    const ask = { build_id: now.build.id, from_build_id: other.build.id };
    expect(await run({ ...t, make }, ask)).toBe('engine-timeout: over 60 s');
    expect(await t.call.builds.list()).toHaveLength(2);
  });
});
