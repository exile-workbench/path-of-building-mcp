// @layer unit. S45 R6, R7: the points a character spends, counted from what PoB holds after its import, and sent with every row measured on its build.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts, EngineRequest, Passive, Tried } from '../engine/protocol.ts';
import { createMeasure } from '../measure/measure.ts';
import { NO_NOTES, nothingTold } from '../measure/measure.testkit.ts';
import { pointsAtLeastOf } from './points.ts';

const passive = (id: number, weaponSet: number | null, type = 'Normal'): Passive => ({
  ...{
    id,
    name: `passive ${String(id)}`,
    type,
    ascendancy: null,
    isQuestReward: false,
    choice: null,
    weaponSet,
    lines: [],
  },
});

const factsWith = (
  base: BuildFacts,
  passives: number,
  allocated: readonly Passive[],
): Pick<BuildFacts, 'identity' | 'passives'> => ({
  identity: { ...base.identity, passives },
  passives: { ...base.passives, allocated },
});

describe('the points a character spends', () => {
  it('in PoE1 are the passives of its tree as PoB counts them', () => {
    const { facts } = corpusState('p1-vortex');
    const allocated = [passive(1, null, 'ClassStart'), passive(2, null), passive(3, null)];

    expect(pointsAtLeastOf('poe1', factsWith(facts, 2, allocated))).toEqual({ tree: 2 });
  });

  it('in PoE2 pay a passive of one weapon set and one of the other with one point', () => {
    const { facts } = corpusState('p2-made-two-sets');
    const allocated = [
      passive(1, 0, 'ClassStart'),
      ...[10, 11, 12, 13].map((id) => passive(id, 0)),
      ...[20, 21, 22].map((id) => passive(id, 1)),
      ...[30, 31, 32, 33, 34].map((id) => passive(id, 2)),
    ];

    // 12 passives as PoB counts them: 4 of both sets, 3 of set 1 and 5 of set 2, which cost 5 points.
    expect(pointsAtLeastOf('poe2', factsWith(facts, 12, allocated))).toEqual({
      tree: 9,
      weaponSets: [3, 5],
    });
  });

  it('in PoE2 with no passive of a weapon set are those of the tree', () => {
    const { facts } = corpusState('p2-made-two-sets');
    const allocated = [passive(1, 0, 'ClassStart'), passive(10, 0), passive(11, 0)];

    expect(pointsAtLeastOf('poe2', factsWith(facts, 2, allocated))).toEqual({
      tree: 2,
      weaponSets: [0, 0],
    });
  });
});

const STATE = corpusState('p2-flameblast');
const NOTES = NO_NOTES;
const UNCHANGED = {
  base: { outputs: STATE.outputs, facts: STATE.facts },
  after: { outputs: STATE.outputs, facts: STATE.facts },
  notes: NOTES,
} as const satisfies Tried;

/** The requests a measurement of two candidates on `build` sends, the control's included. */
const sentFor = async (
  build: Parameters<ReturnType<typeof createMeasure>>[0]['build'],
): Promise<readonly Extract<EngineRequest, { readonly op: 'try' }>[]> => {
  const sent: Extract<EngineRequest, { readonly op: 'try' }>[] = [];
  const measure = createMeasure({
    ask: async (_, request) => {
      sent.push(request);
      return Promise.resolve({ ok: true, value: UNCHANGED });
    },
    differing: () => [],
    prepare: (_, changes) => ({ changes, assumed: [] }),
    describe: nothingTold,
  });
  const candidates = ['a', 'b'].map((option) => ({
    ...{ name: option, marks: [] },
    changes: [{ kind: 'config', option, value: true }] as const,
  }));
  await measure({ build, options: [], candidates, signal: new AbortController().signal });
  return sent;
};

describe('a row measured on the build of a character', () => {
  it('sends the points it spends, so the engine counts none of them fewer', async () => {
    const pointsAtLeast = { tree: 77, weaponSets: [3, 5] } as const;
    const sent = await sentFor(buildOf('poe2', { pointsAtLeast }));

    const rows = sent.filter(({ changes }) => changes.length > 0);
    expect(rows.map((request) => request.pointsAtLeast)).toEqual([pointsAtLeast, pointsAtLeast]);
  });

  it('of a build of any other source sends none', async () => {
    const sent = await sentFor(buildOf('poe2'));

    expect(sent).toHaveLength(3);
    expect(sent.filter((request) => 'pointsAtLeast' in request)).toEqual([]);
  });
});
