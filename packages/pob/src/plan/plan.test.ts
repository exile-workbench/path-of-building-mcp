// @layer unit. S45 R1 to R4, R8, AC2, AC5, AC6: the greedy steps, the whole plan measured once, the path to a passive and the respec, on a played engine.
import { describe, expect, it } from 'vitest';
import type { Change } from '../engine/protocol.ts';
import { planOf } from './plan.ts';
import type { Plan } from './plan.ts';
import { planText } from './plan-text.ts';
import { overlapping, planBench, takenBy } from './plan.testkit.ts';

const done = (plan: Awaited<ReturnType<typeof planOf>>): Plan => {
  if (!plan.ok) {
    throw new Error(`the plan was refused: ${plan.error.message}`);
  }
  return plan.value;
};

const pointsPlan = (plan: Plan): Extract<Plan, { readonly kind: 'points' }> => {
  if (plan.kind !== 'points') {
    throw new Error(`a plan of points was asked, ${plan.kind} came`);
  }
  return plan;
};

const isRemoval = (change: Change): boolean => change.kind === 'passive' && change.act === 'remove';

describe('the plan', () => {
  it('prints the whole plan as measured and no sum of its steps', async () => {
    const t = await planBench(overlapping());

    const plan = pointsPlan(done(await planOf(t.context, { points: 2 })));
    const text = planText(plan).join('\n');

    // Equal per point: the lower id first, the next from the build with it.
    expect(plan.steps.map(({ row }) => [row.name, row.score])).toEqual([
      ['Heavy Buffer', 0.2],
      ['Blood Rush', (1250 - 1200) / 1200],
    ]);
    expect(plan.whole?.row.score).toBe(0.25);
    expect(text).toContain('score +25%');
    // Neither the sum of the scores alone (+40 %) nor of the steps (+24.2 %) is printed.
    expect(text).not.toMatch(/\+40(?:\.0)?%|\+24\.2%/u);
  });

  it('is not measured when PoB does not hold it as connected', async () => {
    const t = await planBench({
      ...overlapping(),
      refuses: (changes) => takenBy(changes).size > 1,
    });

    const plan = pointsPlan(done(await planOf(t.context, { points: 2 })));
    const text = planText(plan).join('\n');

    expect(plan.steps).toHaveLength(2);
    expect(plan.whole?.row).toMatchObject({
      status: 'not-measured',
      score: null,
      reason: { code: 'not-applied' },
    });
    expect(text).toMatch(/^The whole plan: not-measured: PoB did not take the change/u);
    expect(text).not.toMatch(/^The whole plan.*score/mu);
  });

  it('gives back no passive without swap', async () => {
    const t = await planBench({ ...overlapping(), allocated: [12, 13] });

    const plan = pointsPlan(done(await planOf(t.context, { points: 1 })));

    expect(plan.respec).toBeNull();
    const asked = t.requests.flatMap((request) => ('changes' in request ? request.changes : []));
    expect(asked.filter(isRemoval)).toEqual([]);
    expect(plan.whole?.row.changes.filter(isRemoval)).toEqual([]);
  });

  it('takes the best that breaks nothing and shows the better one that breaks under it', async () => {
    const t = await planBench({
      passives: [
        { id: 10, path: [10] },
        { id: 11, path: [11] },
      ],
      damage: (taken) => 1000 + (taken.has(10) ? 500 : 0) + (taken.has(11) ? 100 : 0),
      breaks: (changes) => takenBy(changes).has(10),
    });

    const plan = pointsPlan(done(await planOf(t.context, { points: 1 })));

    expect(plan.steps.map(({ row, broken }) => [row.name, broken?.name])).toEqual([
      ['Blood Rush', 'Heavy Buffer'],
    ]);
    expect(planText(plan).join('\n')).toMatch(/Blood Rush[^]*BREAKS Cold resistance/u);
  });

  it('ends when no passive within the points left raises the score, and names them unspent', async () => {
    const t = await planBench({
      passives: [{ id: 10, path: [1, 10] }],
      damage: (taken) => (taken.has(10) ? 1100 : 1000),
    });

    const plan = pointsPlan(done(await planOf(t.context, { points: 3 })));

    expect(plan.steps.map(({ row, points }) => [row.name, points])).toEqual([['Heavy Buffer', 2]]);
    expect(plan.end).toEqual({ kind: 'no-gain', left: 1 });
    expect(planText(plan).join('\n')).toContain(
      'No passive within 1 point raises the score: 1 point left unspent',
    );
  });

  it('reaches a passive by its path and shows what each node of it added', async () => {
    const t = await planBench({
      passives: [],
      damage: (taken) => 1000 + (taken.has(1) ? 50 : 0) + (taken.has(11) ? 150 : 0),
    });

    const plan = done(await planOf(t.context, { to: 'Blood Rush' }));
    if (plan.kind !== 'to') {
      throw new Error(`a path was asked, ${plan.kind} came`);
    }

    expect(plan.nodes.map(({ id, name, share }) => [id, name, share])).toEqual([
      [1, 'Attribute', 0.05],
      [11, 'Blood Rush', 0.2 - 0.05],
    ]);
    expect(plan.whole.row.score).toBe(0.2);
  });

  it('answers a passive allocated already with no measurement', async () => {
    const t = await planBench({ ...overlapping(), allocated: [11] });
    const before = t.requests.length;

    const plan = done(await planOf(t.context, { to: 'blood rush' }));

    expect(plan).toEqual({ kind: 'allocated already', target: { id: 11, name: 'Blood Rush' } });
    expect(t.requests.slice(before).map(({ op }) => op)).toEqual(['measure']);
  });

  it('gives back the weakest passive within swap, skips one that breaks, and measures the pair against the build as it was', async () => {
    const t = await planBench({
      // 13 is listed too: the steps must not take again what the respec gave back (18.12.2026, p1-dual-savior).
      passives: [
        { id: 11, path: [11] },
        { id: 13, path: [13] },
      ],
      damage: (taken) => 1000 + (taken.has(11) ? 300 : 0),
      allocated: [12, 13],
      breaks: (changes) =>
        changes.some(
          (change) => change.kind === 'passive' && change.act === 'remove' && change.passive === 12,
        ),
    });

    const plan = pointsPlan(done(await planOf(t.context, { points: 1, swap: 1 })));

    expect(plan.respec?.out.map(({ passive }) => passive.name)).toEqual(['Twin Star']);
    expect(plan.respec?.skipped.map(({ passive }) => passive.name)).toEqual([
      'Constricting Command',
    ]);
    expect(plan.steps.map(({ row }) => row.name)).toEqual(['Blood Rush']);
    expect(plan.whole?.row.changes.map((change) => change.kind)).toEqual(['passive', 'passive']);
    expect(plan.points.spent).toBe(1);
    const text = planText(plan).join('\n');
    expect(text).toContain('Given back, 1 point of a swap of 1 point: Twin Star (Twin Star)');
    expect(text).toContain('Not given back: Constricting Command: it breaks Cold resistance');
    const added = t.requests
      .flatMap((request) => ('changes' in request ? request.changes : []))
      .filter((change) => change.kind === 'passive' && change.act === 'add');
    expect(added.filter((change) => takenBy([change]).has(13))).toEqual([]);
    expect(text).toContain('of the 1 asked and the 1 given back');
  });

  it('refuses both points and to, and swap with to, before anything is measured', async () => {
    const t = await planBench(overlapping());
    const before = t.requests.length;

    const both = await planOf(t.context, { points: 1, to: 'Blood Rush' });
    const neither = await planOf(t.context, {});
    const swapTo = await planOf(t.context, { to: 'Blood Rush', swap: 2 });

    expect([both, neither, swapTo].map((each) => (each.ok ? 'ok' : each.error.code))).toEqual([
      'bad-arguments',
      'bad-arguments',
      'bad-arguments',
    ]);
    expect(t.requests).toHaveLength(before);
  });
});
