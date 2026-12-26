// Test kit of S44's tests: the popups of PoB's own window and the numbers that stand still, as the corpus recorded them (the corpus spec C3).
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import { corpusBuilds, type CorpusBuild } from '../../../tools/pob-corpus/src/builds.ts';
import type { Outputs } from '../src/engine/protocol.ts';
import {
  ValueSchema,
  changedBy,
  differentNames,
  expectedOf,
  fromFile,
  type FileValue,
  type Vendor,
} from './corpus.testkit.ts';

/** A modifier in a popup, as the modifier holds it. `section` is the label of its table, null where it has none. */
type PopupLine = {
  readonly section: string | null;
  readonly value: FileValue;
  readonly type: string;
  readonly stat: string;
  readonly source: string;
  readonly name: string;
  readonly flags: string;
  readonly tags: string;
};
export type Popup = {
  readonly text: readonly string[];
  readonly lines: readonly PopupLine[];
  /** What PoB shows in columns of its own, as the slots of PoE2's mana. */
  readonly tables: readonly {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly FileValue[])[];
  }[];
};

// The parts `tools/pob-corpus/src/measurement.ts` writes.
const RowSchema = z.tuple([
  ValueSchema,
  z.string(),
  z.string(),
  z.string(),
  z.string(),
  z.string(),
  z.string(),
]);
const PopupsSchema = z.record(
  z.string(),
  z.array(
    z.union([
      z.object({ text: z.array(z.string()) }),
      z.object({ columns: z.array(z.string()), rows: z.array(z.array(ValueSchema)) }),
      z.object({ label: z.string().nullable(), rows: z.array(RowSchema) }),
    ]),
  ),
);
const ChangedSchema = z.record(z.string(), z.tuple([ValueSchema, ValueSchema]));
const StillSchema = z.object({
  ring: ChangedSchema,
  lines: z.array(z.object({ id: z.string(), rest: z.string().nullable(), changed: ChangedSchema })),
});

/**
 * The popups PoB's own window opens on a build of the corpus, by the name of the output. One that PoB does not have is not there.
 * @public S44's tests compare the lines of an answer with it.
 */
export const popupsOf = (build: string): ReadonlyMap<string, Popup> => {
  const popups = Object.entries(PopupsSchema.parse(expectedOf(build).popups));
  return new Map(
    popups.map(([output, sections]) => {
      const text = sections.flatMap((section) => ('text' in section ? section.text : []));
      const tables = sections.filter((section) => 'columns' in section);
      const lines = sections
        .filter((section) => 'label' in section)
        .flatMap(({ label, rows }) =>
          rows.map(([value, type, stat, source, name, flags, tags]) => ({
            ...{ section: label, value, type, stat, source, name, flags, tags },
          })),
        );
      return [output, { text, lines, tables }];
    }),
  );
};

/** A line on a ring that had none, which leaves the output `asks` as it was. */
type StillCase = {
  readonly build: string;
  readonly id: string;
  readonly slot: string;
  /** The text of the ring with no lines: it goes into the slot first. The line goes below it. */
  readonly ring: string;
  readonly line: string;
  /** What PoB did not understand of the line, null when it read it whole. */
  readonly rest: string | null;
  readonly asks: string;
  /** The outputs with the ring of no lines, and with the line on it. */
  readonly before: Outputs;
  readonly after: Outputs;
};

const ringCases = (
  build: string,
  { slot, ring, lines }: NonNullable<CorpusBuild['still']>,
): readonly StillCase[] => {
  const expected = expectedOf(build);
  const measured = StillSchema.parse(expected.still);
  const bare = changedBy(expected.outputs, measured.ring);
  const before = fromFile(bare);
  return lines.map(({ id, line, asks }) => {
    const found = measured.lines.find((each) => each.id === id);
    if (found === undefined) {
      throw new Error(`the expected file of ${build} holds no line ${id}`);
    }
    const after = fromFile(changedBy(bare, found.changed));
    return { build, id, slot, ring, line, rest: found.rest, asks, before, after };
  });
};

/**
 * The cases of one game in which the asked output did not move. A line that moves it on that build is not among them.
 * @public S44's tests of a number that stands still read it.
 */
export const stillCases = (vendor: Vendor): readonly StillCase[] =>
  corpusBuilds()
    .filter((build) => build.vendor === vendor && build.whatIfOf === undefined)
    .flatMap(({ id, still }) => (still === undefined ? [] : ringCases(id, still)))
    .filter(({ asks, before, after }) => !differentNames(before, after).includes(asks));
