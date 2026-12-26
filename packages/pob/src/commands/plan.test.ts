// @layer unit. S45 R5, R9, R10, D-S45-1: the command `plan` as a held run: its arguments, its text with the basis last, the points it rests on, what a call past its wait answers, and `cancel` that measures the steps done as one state.
import { flush } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { Change, ListRow } from '../engine/protocol.ts';
import { addedIdsOf, bench, twoSetsWorld, untilGone } from './commands.testkit.ts';
import type { Bench } from './commands.testkit.ts';
import type { Call } from './command.ts';
import { inCommonOf } from './in-common.ts';
import { planCommand, planRunText } from './plan.ts';

const row = (name: string, id: number): ListRow => ({
  ...{ name, marks: [] },
  changes: [{ kind: 'passive', act: 'add', weaponSet: 0, path: [{ id }] }],
});

const idsOf = addedIdsOf;

/** Heavy Buffer gives the most, Blood Rush less; the list is the same at every step. */
const planWorld = (rows = [row('Heavy Buffer', 10), row('Blood Rush', 11)]) => ({
  ...twoSetsWorld(),
  named: () => ({ rows, note: null }),
  told: (changes: readonly Change[]) => {
    const ids = idsOf(changes);
    if (ids.includes(10)) {
      return { outputs: { CombinedDPS: 1_000_000 } };
    }
    return { outputs: ids.includes(11) ? { CombinedDPS: 900_000 } : {} };
  },
});

/** Every candidate `try` after the first `free` hangs while `holding` says so, until its run ends. */
const hanging = (free: number): Bench & { readonly release: () => void } => {
  let seen = 0;
  let holding = true;
  const t = bench({
    world: planWorld(),
    before: async (request, signal) => {
      await Promise.resolve();
      if (request.op !== 'try' || request.changes.length === 0) {
        return null;
      }
      seen += 1;
      return holding && seen > free ? untilGone(signal) : null;
    },
  });
  return {
    ...t,
    release: () => {
      holding = false;
    },
  };
};

const callOf = (t: Bench): Call => ({
  ...inCommonOf(t.deps),
  signal: new AbortController().signal,
});

describe('plan', () => {
  // S45 AC12, D3: the faces themselves live in the daemon, which this package does not import.
  it('answers the same text for the JSON text ew-pob sends and the object an MCP tool call holds', async () => {
    const t = bench({ world: planWorld() });
    const args = { build_id: await t.load(), points: 1 };
    const sent = parseJsonText(JSON.stringify(args));

    const called = await t.text('plan', args);

    expect(called).toMatch(/^The whole plan, measured as one state/u);
    expect(await t.text('plan', sent.ok ? sent.value : null)).toBe(called);
    expect(planCommand.listed.args).toMatchObject({
      type: 'object',
      additionalProperties: false,
      properties: { points: { type: 'integer' }, swap: { default: 0 } },
    });
  });

  it('refuses neither or both of points and to, and swap with to, before it measures anything', async () => {
    const t = bench({ world: planWorld() });
    const id = await t.load();
    const before = t.requests.length;

    const texts = await Promise.all(
      [{}, { points: 1, to: 'Blood Rush' }, { to: 'Blood Rush', swap: 2 }, { points: 16 }].map(
        async (more) => t.text('plan', { build_id: id, ...more }),
      ),
    );

    expect(texts.map((text) => text.split(':')[0])).toEqual([
      'bad-arguments',
      'bad-arguments',
      'bad-arguments',
      'bad-arguments',
    ]);
    expect(texts[0]).toContain('`plan` takes exactly one of `points` and `to`');
    expect(texts[2]).toContain('a path `to` a passive takes none back');
    expect(t.requests).toHaveLength(before);
  });

  it('answers the whole plan first, its steps, and what its numbers stand on last', async () => {
    const t = bench({ world: planWorld() });

    const text = await t.text('plan', { build_id: await t.load(), points: 1 });

    expect(text).toMatch(
      /^The whole plan, measured as one state against the build as it was: .*score \+/u,
    );
    expect(text).toContain('Points: the plan spends 1 of the 1 asked, ');
    expect(text).toContain("on PoB's estimate of what the level and the quests give");
    expect(text).toMatch(/\nStep 1: Heavy Buffer \(id 10\), 1 point, score \+/u);
    expect(text).toMatch(/\nWhat these numbers stand on:\n[^]*$/u);
    expect(text.indexOf('What these numbers stand on:')).toBeGreaterThan(text.indexOf('Step 1'));
  });

  it('says the points left rest on what the character spends when the build records it', async () => {
    const t = bench({ world: planWorld() });
    const held = await t.deps.builds.get(await t.load());
    if (held === null) {
      throw new Error('the bench lost its build');
    }
    const character = await t.deps.builds.put({
      ...held,
      id: 'b00000000000a',
      pointsAtLeast: { tree: 99, weaponSets: [0, 0] },
    });

    const text = await t.text('plan', { build_id: character.id, points: 1 });

    expect(text).toContain("on the 99 points the character spends where PoB's estimate is lower");
  });

  it('past its wait answers the steps done with a run id, and its run answers the plan', async () => {
    const t = hanging(2);
    const call = callOf(t);
    const id = await t.load();
    const asked = planCommand.run({ build_id: id, points: 2, wait_s: 5 }, call);
    await flush(400);
    await t.advance(5000);
    const early = await asked;

    expect(early).toMatchObject({ ok: true });
    const text = early.ok ? early.text : '';
    expect(text).toMatch(
      /^NOT FINISHED: 1 steps done, .*Done so far: step 1: Heavy Buffer, 1 points\./u,
    );
    expect(text).toMatch(/`run` with `run_id` r\d+ answers the rest/u);
    expect(text).toContain('The whole plan is measured as one state once the steps are done');
  });

  it('cancel ends the steps and measures the steps done as one state', async () => {
    const t = hanging(2);
    const call = callOf(t);
    const id = await t.load();
    const started = planCommand.run({ build_id: id, points: 2, wait_s: 0 }, call);
    await flush(400);
    const [live] = call.runs.live();
    if (live === undefined) {
      throw new Error('no run was started');
    }
    t.release();
    const read = await call.runs.read(live.runId, {
      waitMs: 50_000,
      signal: new AbortController().signal,
      cancel: true,
    });
    if (!read.ok) {
      throw new Error(read.error.message);
    }
    const answer = planRunText(read.value, { rows: 0 });
    const text = answer.ok ? answer.value.text : '';

    const first = await started;
    expect(first.ok && first.text.startsWith('NOT FINISHED')).toBe(true);
    expect(read.value.state).toBe('cancelled');
    expect(text).toMatch(/^CANCELLED by `cancel` after 1 step: /u);
    expect(text).toMatch(
      /\nThe whole plan, measured as one state against the build as it was: .*score \+/u,
    );
    expect(text).toContain('Step 1: Heavy Buffer (id 10)');
    expect(text).not.toContain('Step 2');
    expect(text).toContain(
      'The next step was not measured, so the plan ends there with 1 point unspent: the run was ended by `cancel`',
    );
  });
});
