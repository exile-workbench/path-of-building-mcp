// The order in which vitest starts the test files (ADR-0008). Exports longestFirst, noneLost, LongestFirst and orderFor, the config's `sequence`.
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** What vitest kept of a file's last run. */
export type Kept = { readonly duration: number; readonly failed: boolean };
/** What the order reads of a file. */
export type Ordered = { readonly project: { readonly config: { readonly isolate: boolean } } };

/** A file with no usable time may be the longest: it starts first, as one that was red does. */
const weightOf = (kept: Kept | undefined): number =>
  kept !== undefined && !kept.failed && Number.isFinite(kept.duration) ? kept.duration : Infinity;

/**
 * Every file of `files` once: the isolated ones of all projects by their kept times, longest first, then those that share workers as
 * they came, each project's together, or a shared worker would end at each change. With no time kept at all, `files` as they came.
 */
export const longestFirst = <T extends Ordered>(
  files: readonly T[],
  keptOf: (file: T) => Kept | undefined,
): readonly T[] => {
  if (files.every((file) => keptOf(file) === undefined)) {
    return files;
  }
  const { isolated = [], shared = [] } = Object.groupBy(files, ({ project }) =>
    project.config.isolate ? 'isolated' : 'shared',
  );
  const weighed = isolated.map((file) => ({ file, weight: weightOf(keptOf(file)) }));
  // Two infinite weights have no difference that is a number.
  const sorted = weighed.toSorted((a, b) => (a.weight === b.weight ? 0 : b.weight - a.weight));
  return [...sorted.map(({ file }) => file), ...shared];
};

/** `ordered`, or an error when it is not `files` in another order: vitest runs what it is handed and stays green without the rest. */
export const noneLost = <T>(files: readonly T[], ordered: readonly T[]): readonly T[] => {
  const held = new Set(ordered);
  if (ordered.length !== files.length || !files.every((file) => held.has(file))) {
    throw new Error(
      `the order of the test files holds ${String(held.size)} of ${String(files.length)} files in ${String(ordered.length)} places. Fix: longestFirst in packages/config/testing/longest-first.ts`,
    );
  }
  return ordered;
};

/**
 * vitest's own order takes one project after another. The overlay's files wait for windows and PoB's hold the processors, so apart
 * the first left them idle and the second made each other slow.
 */
export class LongestFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const own = await super.sort(files);
    const keptOf = (file: TestSpecification) => this.ctx.cache.getTestSpecificationResult(file);
    return [...noneLost(files, longestFirst(own, keptOf))];
  }
}

/** The config's `sequence` for this command line: a sequencer it names beats `--sequence.shuffle` without a word, so a shuffled run names none. */
export const orderFor = (argv: readonly string[]): { readonly sequencer?: typeof LongestFirst } =>
  argv.some((arg) => arg.startsWith('--sequence.shuffle')) ? {} : { sequencer: LongestFirst };
