// The weights of a slot (S42 R6, R6a): the engine's lines page by page, held in memory, so a run that ended early goes on where it stopped.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../../answers/answer.ts';
import type { PobBuild } from '../../builds/build.ts';
import type { Measurement } from '../../engine/protocol.ts';
import type { LineGain } from '../../engine/weights-request.ts';
import { isBetterWhenLower } from '../../measure/better-when-lower.ts';
import { isReasonOf } from '../../measure/measure.ts';
import { rulerOf, type By } from '../../measure/score.ts';
import type { AtLeastOne, SlotRow, UnfinishedWeights, WeightedLine, Weights } from '../types.ts';
import { slotsPoe1 } from './slots-poe1.ts';
import { slotsPoe2 } from './slots-poe2.ts';

type WeighedBuild = Pick<PobBuild, 'id' | 'game' | 'xml'>;

/** The worn base, or for an empty slot the types its best base is one of, without the subtypes `apart`. */
type WeighedOn =
  | { readonly base: string }
  | { readonly types: AtLeastOne<string>; readonly apart: readonly string[] };

/** The engine request `weights` without its build. */
export type WeighPage = {
  readonly slot: string;
  readonly category: string;
  readonly on: WeighedOn;
  readonly by: readonly { readonly output: string; readonly weight: number }[];
  /** The `last` of the page before. Absent = from the start. */
  readonly after?: string;
};

export type WeighedPage = {
  readonly base: string;
  /** A `gain` that is not a number = a stat of the score is none with this line. */
  readonly lines: readonly LineGain[];
  /** The lines that grant a skill: not weighed, and an item of the kind can have them. */
  readonly skipped: readonly string[];
  /** Null at the end. */
  readonly last: string | null;
};

export type WeightsAsk = {
  readonly build: WeighedBuild;
  /** The build as it is. */
  readonly state: Measurement;
  readonly row: SlotRow;
  /** PoB's name of the worn base, null for an empty slot. */
  readonly worn: string | null;
  readonly by?: By;
  /** The run's. When it falls, the answer is what was weighed until then. */
  readonly signal: AbortSignal;
  /** The held run the weighing belongs to (S41 R32). */
  readonly runId?: string;
};

type PageOptions = Pick<WeightsAsk, 'signal' | 'runId'>;

export type WeightsDeps = {
  /** One request to an engine. It rejects only with the signal's reason, or on a bug. */
  readonly ask: (
    build: WeighedBuild,
    page: WeighPage,
    options: PageOptions,
  ) => Promise<Result<WeighedPage, Refusal>>;
};

/** How many sets are held, the longest unused dropped first. */
const MAX_SETS = 50;

const NOTHING_WEIGHED: UnfinishedWeights = {
  complete: false,
  base: null,
  lines: [],
  unweighed: [],
  ids: [],
  after: null,
} as const;

/** The subtypes another row of the slot table searches for, or none does: a type alone does not stand for them (R6a). */
const apartFrom = (game: Game, types: readonly string[]): readonly string[] => {
  const { rows, refused } = game === 'poe1' ? slotsPoe1() : slotsPoe2();
  const all = Object.entries(rows).flatMap(([name, row]) => row.types ?? [name]);
  return [...all, ...Object.keys(refused)].filter(
    (type) => type.includes(':') && !types.includes(type),
  );
};

/** The score of `by` in the engine's words: outputs by their names, a stat that is better when lower turned round. */
const statsOf = (
  { game }: WeighedBuild,
  state: Measurement,
  by: By | undefined,
): Result<WeighPage['by'], Refusal> => {
  const ruler = rulerOf(game, state, by);
  if (!ruler.ok) {
    return ruler;
  }
  // Weighed against itself, a stat the score counts moves by 0, and one it leaves out has no share at all.
  const { columns } = ruler.value.weigh(state);
  return {
    ok: true,
    value: columns
      .filter(({ weight, relative }) => weight !== 0 && relative !== null)
      .map(({ stat, weight }) => ({
        output: stat,
        weight: isBetterWhenLower(stat) ? -weight : weight,
      })),
  };
};

/** A line that raises the score, with its weight. Any other one is not sent (R6). */
const weightedLine = (line: LineGain): readonly WeightedLine[] => {
  const weight = Number((line.gain / line.value).toPrecision(3));
  return line.gain > 0 && Number.isFinite(weight) ? [{ ...line, weight }] : [];
};

/** Whether its gain says what the line is worth: a score that is no number is no zero (T1), nor is a line PoB does not read. */
const canBeWeighed = ({ gain, value, understood }: LineGain): boolean =>
  understood && Number.isFinite(gain) && (gain <= 0 || value !== 0);

const withPage = (
  { lines, unweighed: before, ids: walked }: UnfinishedWeights,
  { base, lines: more, skipped, last }: WeighedPage,
): Weights => {
  const all = [...lines, ...more.flatMap(weightedLine)];
  const unweighed = [
    ...before,
    ...more.filter((line) => !canBeWeighed(line)).map(({ id, text }) => ({ id, text })),
  ];
  const ids = [...walked, ...more.map(({ id }) => id), ...skipped];
  return last === null
    ? { complete: true, base, lines: all, unweighed, ids }
    : { complete: false, base, lines: all, unweighed, ids, after: last };
};

class WeightsMemory {
  readonly #ask: WeightsDeps['ask'];
  /** The longest unused first: a use moves a set to the end. PoB's data is of one checkout for as long as this lives. */
  readonly #held = new Map<string, Weights>();

  constructor({ ask }: WeightsDeps) {
    this.#ask = ask;
  }

  async weightsOf(asked: WeightsAsk): Promise<Result<Weights, Refusal>> {
    const { build, state, row, worn, by, signal, runId } = asked;
    const options = { signal, ...(runId === undefined ? {} : { runId }) };
    const stats = statsOf(build, state, by);
    if (!stats.ok) {
      return stats;
    }
    const on: WeighedOn =
      worn === null ? { types: row.types, apart: apartFrom(row.game, row.types) } : { base: worn };
    const page = { slot: row.slot, category: row.queryModsKey, on, by: stats.value };
    const key = JSON.stringify([build.id, page]);
    let weights = this.#held.get(key) ?? NOTHING_WEIGHED;
    this.#hold(key, weights);
    while (!weights.complete) {
      const { after } = weights;
      const next = await this.#next(build, after === null ? page : { ...page, after }, options);
      if (next === null) {
        break;
      }
      if (!next.ok) {
        return next;
      }
      weights = withPage(weights, next.value);
      this.#hold(key, weights);
    }
    return { ok: true, value: weights };
  }

  /** The page, null when the run ended before it. */
  async #next(
    build: WeighedBuild,
    page: WeighPage,
    options: PageOptions,
  ): Promise<Result<WeighedPage, Refusal> | null> {
    const { signal } = options;
    let next: Result<WeighedPage, Refusal> | null = null;
    try {
      signal.throwIfAborted();
      next = await this.#ask(build, page, options);
    } catch (error) {
      // A bug that surfaces while the run ends is still a bug.
      if (!signal.aborted || !isReasonOf(signal, error)) {
        throw error;
      }
    }
    return next;
  }

  #hold(key: string, weights: Weights): void {
    this.#held.delete(key);
    this.#held.set(key, weights);
    for (const old of [...this.#held.keys()].slice(0, -MAX_SETS)) {
      this.#held.delete(old);
    }
  }
}

/**
 * The weights of a slot, and the memory that holds them. An answer with `complete: false` makes no query: the run ended
 * first, and the same ask again weighs only the lines left.
 */
export const createWeights = (
  deps: WeightsDeps,
): { readonly weightsOf: (ask: WeightsAsk) => Promise<Result<Weights, Refusal>> } => {
  const memory = new WeightsMemory(deps);
  return { weightsOf: async (ask) => memory.weightsOf(ask) };
};
