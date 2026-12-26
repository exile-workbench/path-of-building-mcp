// @layer unit. S45 R5, R10, AC4, AC10, T12.1: the words of a plan: its points and what they rest on, the weapon set of a passive of one set.
import { describe, expect, it } from 'vitest';
import { planText } from './plan-text.ts';
import { planOf } from './plan.ts';
import type { PlanAsked } from './plan.ts';
import { overlapping, planBench } from './plan.testkit.ts';
import type { PlanBench } from './plan.testkit.ts';

const textOf = async (t: PlanBench, asked: PlanAsked, spends?: number): Promise<string> => {
  const plan = await planOf(spends === undefined ? t.context : { ...t.context, spends }, asked);
  if (!plan.ok) {
    throw new Error(`the plan was refused: ${plan.error.message}`);
  }
  return planText(plan.value).join('\n');
};

describe('the text of a plan', () => {
  it('prints its points, the points left and what they rest on', async () => {
    const t = await planBench(overlapping());

    const estimate = await textOf(t, { points: 2 });
    const spent = await textOf(t, { points: 2 }, 54);

    // The bench's engine tells 3 points left after any path.
    expect(estimate).toContain(
      "Points: the plan spends 2 of the 2 asked, 3 left after it, on PoB's estimate of what the level and the quests give",
    );
    expect(spent).toContain(
      "3 left after it, on the 54 points the character spends where PoB's estimate is lower",
    );
  });

  it('names the weapon set of a passive that counts for one', async () => {
    const t = await planBench(overlapping());

    const second = await textOf(t, { points: 1, weaponSet: 2 });
    const both = await textOf(t, { points: 1 });

    expect(second).toMatch(/Step 1: Heavy Buffer \(id 10, weapon set 2\)/u);
    expect(both).toMatch(/Step 1: Heavy Buffer \(id 10\)/u);
    expect(both).not.toContain('weapon set');
  });
});
