// `measure` with its base held against the record of the build (S41 R3): the outputs of its first measurement. An engine that reads another base is asked no more, and a second one decides which of the two was right.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { BuildStore } from '../builds/build-store.ts';
import type { PobBuild } from '../builds/build.ts';
import type { ServedVersions } from '../builds/read-build.ts';
import { firstOf } from '../commands/words.ts';
import type { Pool } from '../engine/pool.ts';
import type { EngineValues, Outputs } from '../engine/protocol.ts';
import { differingOutputs, sameOutputs } from '../engine/reference.ts';
import { createMeasure } from './measure.ts';
import type { MeasureAsk, MeasureDeps, MeasuredList } from './measure.ts';

type OnRecordDeps = Pick<MeasureDeps, 'prepare' | 'describe'> & {
  readonly ask: Pool['ask'];
  readonly builds: Pick<BuildStore, 'setMeasured'>;
  readonly versions: ServedVersions;
};

type MeasuredOnRecord = MeasuredList & {
  /** What the answer has to say of the record, in words. Empty when the base is what it always was. */
  readonly recordNotes: readonly string[];
};

export type MeasureOnRecord = (
  ask: Omit<MeasureAsk, 'build'> & {
    readonly build: Pick<PobBuild, 'id' | 'game' | 'xml' | 'measured'>;
  },
) => Promise<Result<MeasuredOnRecord, Refusal>>;

const NAMES_SHOWN = 10;

type Verdict = {
  /** Looks at an answer of the control row. */
  readonly accept: (value: EngineValues[keyof EngineValues]) => boolean;
  /** In what the last base differs from the record. Empty = they agree, or there is no record. */
  readonly differs: () => readonly string[];
};

const verdictOn = (record: Outputs | null): Verdict => {
  let differs: readonly string[] = [];
  let before: Outputs | null = null;
  return {
    accept: (value) => {
      if (record === null || !('base' in value && 'after' in value)) {
        return true;
      }
      const { outputs } = value.base;
      differs = differingOutputs(record, outputs);
      // The engine before this one read the same: the record is what is wrong.
      const isConfirmed = before !== null && sameOutputs(before, outputs);
      before = outputs;
      return differs.length === 0 || isConfirmed;
    },
    differs: () => differs,
  };
};

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const noTwoAlike = (id: string, names: readonly string[]): Refusal => ({
  code: 'base-differs',
  message: `Build ${id} itself reads otherwise than when it was first measured, and two new Path of Building processes do not agree on it either, so no number is shown. They differ in ${firstOf(names, NAMES_SHOWN)}.`,
  hint: 'a defect of this module or of Path of Building on this build, never a property of the changes',
});

/** Null = written. */
const written = async (work: () => Promise<unknown>): Promise<string | null> => {
  let failure: string | null = null;
  try {
    await work();
  } catch (error) {
    failure = `The numbers of the build itself could not be recorded: ${reasonOf(error)}. A later call cannot be held against them`;
  }
  return failure;
};

export const createMeasureOnRecord =
  ({ ask: askPool, builds, versions, ...parts }: OnRecordDeps): MeasureOnRecord =>
  async (asked) => {
    const { build } = asked;
    const pin = versions[build.game].commit;
    const record = build.measured?.pin === pin ? build.measured.outputs : null;
    const verdict = verdictOn(record);
    const measure = createMeasure({
      ...parts,
      differing: differingOutputs,
      // The control row alone changes nothing. The other rows are held to its base.
      ask: async (game, request, options) =>
        askPool(
          game,
          request,
          request.changes.length === 0 ? { ...options, accept: verdict.accept } : options,
        ),
    });
    const done = await measure(asked);
    const names = verdict.differs();
    if (!done.ok) {
      return done.error.code === 'base-differs'
        ? { ok: false, error: noTwoAlike(build.id, names) }
        : done;
    }
    const isWrong = names.length > 0;
    const failure =
      record === null || isWrong
        ? await written(async () =>
            builds.setMeasured(build.id, { pin, outputs: done.value.base.outputs }),
          )
        : null;
    const recordNotes = [
      ...(isWrong
        ? [
            `WARNING: the record of this build was wrong: two Path of Building processes agree on other numbers for it than were first measured, and those stand here. They differ in ${firstOf(names, NAMES_SHOWN)}`,
          ]
        : []),
      ...(failure === null ? [] : [failure]),
    ];
    return { ok: true, value: { ...done.value, recordNotes } };
  };
