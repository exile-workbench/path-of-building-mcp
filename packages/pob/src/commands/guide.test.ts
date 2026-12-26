// @layer unit. S43 R41: the command `guide` sets, shows and clears the guide of a line, at a stage, and says what it refuses.
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { sets } from '../answers/answers.testkit.ts';
import { callWith, playedLines, type Lines } from '../lines/lines.testkit.ts';
import { xmlOf } from './commands.testkit.ts';
import { guideCommand } from './guide.ts';
import { fakePool } from './pool.testkit.ts';

const run = async (t: Lines, args: unknown): Promise<string> => {
  const answer = PobRunAnswerSchema.parse(await guideCommand.run(args, callWith(t)));
  return answer.ok ? answer.text : `${answer.code}: ${answer.message}`;
};

const guideIn = async (t: Lines, id: string) => {
  const guide = await t.lines.guide((await t.lines.lineOf(id)) ?? '');
  return guide.kind === 'held' ? guide.value : null;
};

describe('guide', () => {
  it('sets a guide for the whole line, shows it on a new import and clears it', async () => {
    const t = playedLines();
    const { id } = (await t.add('his', 'import')).build;
    const guide = (await t.add('orb', 'code')).build;
    expect(await run(t, { build_id: id })).toContain(`No guide is set for ${id} "the his"`);
    expect(await run(t, { build_id: id, guide_build_id: guide.id })).toContain(
      `The guide of ${id} "the his" is now ${guide.id} "the orb", its sets as they were saved`,
    );
    expect(await guideIn(t, id)).toMatchObject({ id: guide.id, xml: guide.xml, stage: null });
    const fresh = (await t.add('fresh', 'import', { from: id })).build;
    expect(await run(t, { build_id: fresh.id })).toContain(
      `The guide of ${fresh.id} "the fresh" is ${guide.id} "the orb"`,
    );
    expect(await run(t, { build_id: fresh.id, clear: true })).toContain('has no guide now');
    expect(await guideIn(t, id)).toBeNull();
  });

  it('keeps the guide on the stage that is asked, as a build of its own', async () => {
    const t = playedLines();
    const { id } = (await t.add('his', 'import')).build;
    const at = (active: number) => {
      const all = sets(active, 'Early', 'Late');
      return { sets: { trees: all, items: all, skills: all, config: all } };
    };
    const guide = (await t.add('orb', 'code', { facts: at(1) })).build;
    const late = xmlOf('poe2', 'late');
    const staged: Lines['call'] = {
      ...t.call,
      engines: fakePool(async (request, { signal }) => {
        const reply = await t.call.engines.ask('poe2', request, { signal });
        const isStaged = request.op === 'measure' && request.changes[0]?.kind === 'stage';
        return isStaged && reply.ok && 'facts' in reply.value
          ? { ok: true, value: { ...reply.value, xml: late } }
          : reply;
      }),
    };
    const ask = { build_id: id, guide_build_id: guide.id };
    expect(await run(t, ask)).toContain('"the orb", at stage "Early"');
    expect(await run({ ...t, call: staged }, { ...ask, stage: 'late' })).toContain(
      '"the orb, stage Late", at stage "Late"',
    );
    const kept = await guideIn(t, id);
    expect(kept).toMatchObject({ xml: late, stage: 'Late' });
    expect((await t.call.builds.get(kept?.id ?? ''))?.source).toMatchObject({ parent: guide.id });
    expect(await run(t, { ...ask, stage: 'Middle' })).toContain('unknown-stage');
  });

  it('gives a build that is in no line one, and refuses what makes no sense', async () => {
    const t = playedLines();
    const poe1 = (await t.add('old', 'code', { game: 'poe1' })).build;
    const { id } = (await t.add('his', 'import')).build;
    const later = playedLines().lines;
    expect(await run({ ...t, lines: later }, { build_id: id })).toContain('No guide is set');
    expect(await later.lineOf(id)).not.toBeNull();
    expect(await run(t, { build_id: id, guide_build_id: poe1.id })).toContain(
      `bad-arguments: The guide ${poe1.id} is of poe1, the build of poe2`,
    );
    expect(await run(t, { build_id: id, stage: 'Late' })).toContain('needs `guide_build_id`');
    expect(await run(t, { build_id: id, guide_build_id: id, clear: true })).toContain(
      '`clear` stands alone',
    );
    expect(await run(t, { build_id: 'b000000000000' })).toContain('unknown-build');
    const full: Lines['lines']['setGuide'] = async () =>
      Promise.resolve({ ok: false, error: { code: 'too-many', message: '200 guides' } });
    const answer = await guideCommand.run(
      { build_id: id, guide_build_id: id },
      callWith({ ...t, lines: { ...t.lines, setGuide: full } }),
    );
    expect(answer).toMatchObject({ ok: false, code: 'too-many' });
  });
});
