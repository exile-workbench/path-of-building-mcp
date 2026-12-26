// Test kit of S41 AC5: a build `change` made, loaded by a fresh engine, against what `try` said of the same changes.
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import type { Outputs } from '../src/engine/protocol.ts';
import { RowSchema } from '../src/measure/row.ts';
import {
  expectedOutputs,
  measuredOf,
  outputDifferences,
  withEngine,
  fileOf,
  type Vendor,
} from './corpus.testkit.ts';
import { rawOf, storedIn, withFolder, withPobIn, type Opened } from './pob.testkit.ts';

/** One state. Kinds that touch each other's things in nothing share one: a state costs some ten loads of the build. */
export type MadeCase = {
  readonly corpus: string;
  readonly changes: readonly unknown[];
  /** The corpus build whose tree comes in before the changes. */
  readonly treeOf?: string;
};

export const on = (corpus: string, ...changes: readonly unknown[]): MadeCase => ({
  corpus,
  changes,
});

/** A ring with a rolled line. */
export const ring = (base: string): string =>
  `Rarity: RARE\nTrial Loop\n${base}\nImplicits: 0\n{range:0.3}+(50-90) to maximum Life`;

/** The answers call a not-a-number what they call an absent one: not computed here. */
const computed = (outputs: Outputs): Outputs =>
  new Map([...outputs].filter(([, value]) => !Number.isNaN(value)));

type Made = {
  readonly name: string;
  /** The corpus numbers of the build with every output `try` moved at its new end. */
  readonly told: Outputs;
  readonly moved: number;
  readonly xml: string;
};

const StoredSchema = z.object({ xml: z.string() });

const loaded = async (pob: Opened, corpus: string): Promise<string> =>
  await pob.made('load', { xml: fileOf(corpus) });

const madeBy = async (pob: Opened, dir: string, made: MadeCase): Promise<Made> => {
  const { corpus, changes, treeOf } = made;
  const tree =
    treeOf === undefined ? [] : [{ kind: 'tree', from_build_id: await loaded(pob, treeOf) }];
  const asked = { build_id: await loaded(pob, corpus), changes: [...tree, ...changes] };
  const { data } = await pob.answered('try', asked);
  const { moved } = z.object({ row: RowSchema }).parse(data).row;
  const told = new Map(computed(expectedOutputs(corpus)));
  for (const { name, to } of moved) {
    told.delete(name);
    for (const [key, value] of rawOf(name, to)) {
      told.set(key, value);
    }
  }
  const { xml } = storedIn(dir, await pob.made('change', asked), StoredSchema);
  return { name: JSON.stringify(made), told, moved: moved.length, xml };
};

/** The states that moved nothing, and each output a fresh engine reads otherwise than `try` said. */
export const compareMade = async (
  vendor: Vendor,
  cases: readonly MadeCase[],
): Promise<{ readonly still: readonly string[]; readonly wrong: readonly string[] }> => {
  const made = await withFolder(
    async (dir) =>
      await withPobIn(dir, async (pob) => {
        const all: Made[] = [];
        for (const each of cases) {
          all.push(await madeBy(pob, dir, each));
        }
        return all;
      }),
  );
  const wrong = await withEngine(vendor, async (ask) => {
    const found: string[] = [];
    for (const { name, told, xml } of made) {
      const { outputs } = measuredOf(await ask({ op: 'measure', xml, changes: [] }));
      const lines = outputDifferences(told, computed(outputs));
      found.push(...lines.map((line) => `${name}: ${line}`));
    }
    return found;
  });
  return { still: made.filter(({ moved }) => moved === 0).map(({ name }) => name), wrong };
};
