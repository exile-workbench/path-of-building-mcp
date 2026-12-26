// A played tree for plans: a few passives of the bench's names, the damage they give together, the one that breaks and the plan PoB does not hold. Test code only.
import { parseJsonText } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobBuild } from '../builds/build.ts';
import { bench, twoSetsWorld } from '../commands/commands.testkit.ts';
import type { Call } from '../commands/command.ts';
import { inCommonOf } from '../commands/in-common.ts';
import { EngineChangeSchema } from '../engine/change-schema.ts';
import type { Change, EngineRequest, ListRow, Passive } from '../engine/protocol.ts';
import type { PlanContext } from './plan.ts';

/** A passive of the played tree: `path` ends with its own id and holds what has to be taken before it. */
type TreePassive = { readonly id: number; readonly path: readonly number[] };

export type Tree = {
  readonly passives: readonly TreePassive[];
  /** The damage of the build with these passives taken by the plan. */
  readonly damage: (taken: ReadonlySet<number>) => number;
  /** True = these changes break a resistance. */
  readonly breaks?: (changes: readonly Change[]) => boolean;
  /** True = PoB does not hold these changes as connected (S41 R2). */
  readonly refuses?: (changes: readonly Change[]) => boolean;
  /** The passives the build has before the plan, all of them on the bench's names. */
  readonly allocated?: readonly number[];
};

const NAMES: Readonly<Record<number, string>> = {
  10: 'Heavy Buffer',
  11: 'Blood Rush',
  12: 'Constricting Command',
  13: 'Twin Star',
} as const;

const nameOf = (id: number): string => NAMES[id] ?? 'Attribute';

const ChangesSchema = z.array(EngineChangeSchema);

/** What the plan took: the ids its passive changes leave allocated, beyond the build's own. */
export const takenBy = (changes: readonly Change[]): ReadonlySet<number> => {
  const taken = new Set<number>();
  for (const change of changes) {
    if (change.kind === 'passive' && change.act === 'add') {
      change.path.forEach(({ id }) => taken.add(id));
    } else if (change.kind === 'passive') {
      taken.delete(change.passive);
    }
  }
  return taken;
};

/** The changes the bench's engine made of an XML it saved (`xmlOf`). */
const changesIn = (xml: string): readonly Change[] => {
  const played = / changes="([^"]*)"/u.exec(xml)?.[1];
  if (played === undefined) {
    return [];
  }
  const parsed = parseJsonText(decodeURIComponent(played));
  if (!parsed.ok) {
    throw new Error('the bench saved an XML whose changes are no JSON');
  }
  return ChangesSchema.parse(parsed.value);
};

const listedOf = (
  tree: Tree,
  { xml, ask }: Extract<EngineRequest, { readonly op: 'list' }>,
): readonly ListRow[] | null => {
  if ('candidates' in ask || ask.list !== 'passives') {
    return null;
  }
  const taken = takenBy(changesIn(xml));
  return tree.passives
    .filter(({ id }) => !taken.has(id))
    .map(({ id, path }) => ({ id, path: path.filter((step) => !taken.has(step)) }))
    .filter(({ path }) => path.length <= ask.within)
    .map(({ id, path }) => ({
      ...{ name: nameOf(id), marks: [] },
      changes: [
        {
          ...{ kind: 'passive', act: 'add', weaponSet: ask.weaponSet },
          path: path.map((step) => ({ id: step })),
        } as const,
      ],
    }));
};

const passiveOf = (id: number): Passive => ({
  ...{
    id,
    name: nameOf(id),
    type: 'Notable',
    ascendancy: null,
    isQuestReward: false,
    choice: null,
  },
  ...{ weaponSet: 0, lines: [] },
});

export type PlanBench = {
  readonly context: PlanContext;
  readonly call: Call;
  readonly build: PobBuild;
  /** What the engine was asked, in order. */
  readonly requests: readonly EngineRequest[];
};

/** A held build on the played tree, and a call that measures on it as S41's `measure` does. */
export const planBench = async (tree: Tree): Promise<PlanBench> => {
  const world = twoSetsWorld();
  const own = new Set(tree.allocated ?? []);
  const { facts } = world.state;
  const t = bench({
    world: {
      state: {
        ...world.state,
        facts: {
          ...facts,
          passives: { ...facts.passives, allocated: [...own].map(passiveOf) },
        },
      },
      moved: ({ passives: { allocated } }) => {
        const ids = new Set(allocated.map(({ id }) => id).filter((id) => !own.has(id)));
        return { CombinedDPS: tree.damage(ids) };
      },
      told: (changes) => {
        if (tree.refuses?.(changes) === true) {
          return { refused: { code: 'not-applied', message: 'PoB did not take the change' } };
        }
        return tree.breaks?.(changes) === true
          ? { outputs: { ColdResist: -60, MissingColdResist: 65 } }
          : {};
      },
    },
    before: async (request) => {
      await Promise.resolve();
      const rows = request.op === 'list' ? listedOf(tree, request) : null;
      return rows === null ? null : { ok: true, value: { rows, note: null } };
    },
  });
  const id = await t.load();
  const build = await t.deps.builds.get(id);
  if (build === null) {
    throw new Error(`the bench holds no build ${id}`);
  }
  const call: Call = { ...inCommonOf(t.deps), signal: new AbortController().signal };
  return { context: { call, build }, call, build, requests: t.requests };
};

/** Two passives of one point each, +20 % alone and +25 % together. */
export const overlapping = (): Tree => ({
  passives: [
    { id: 10, path: [10] },
    { id: 11, path: [11] },
  ],
  damage: (taken) => {
    const both = taken.has(10) && taken.has(11);
    return both ? 1250 : 1000 + 200 * [10, 11].filter((id) => taken.has(id)).length;
  },
});
