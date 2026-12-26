// What the engine is asked for a waystone (S41 R38): the build as it is, each modifier alone in one request, and all of them as one state.
import type { Result } from '@exile-workbench/contracts';
import type { PobBuild } from '../builds/build.ts';
import type { PobDeps } from '../commands/command.ts';
import type { EngineRequest, EngineValues, Measurement, Outputs } from '../engine/protocol.ts';
import { sameOutputs } from '../engine/reference.ts';
import { blockTitle, changesOf, type SettingModifier } from './changes.ts';
import { lossesOf, verdictOf, type Losses, type Verdict } from './figures.ts';

export type EngineDeps = Pick<PobDeps, 'engines'> & {
  /** The caller's. Aborted = the call rejects with its reason. */
  readonly signal: AbortSignal;
};

type EngineValue = EngineValues[EngineRequest['op']];

type Question<Value> = {
  readonly request: EngineRequest;
  /** The value of the asked kind, null for another shape. */
  readonly take: (value: EngineValue) => Value | null;
  /** False = this engine reads the build itself otherwise, and another one is asked once. */
  readonly sameBase?: (value: Value) => boolean;
};

const failed = (error: string): { readonly ok: false; readonly error: string } => ({
  ok: false,
  error,
});

const asked = async <Value>(
  { engines, signal }: EngineDeps,
  { id, game }: PobBuild,
  { request, take, sameBase = () => true }: Question<Value>,
): Promise<Result<Value, string>> => {
  const accept = (value: EngineValue): boolean => {
    const taken = take(value);
    return taken === null || sameBase(taken);
  };
  const reply = await engines.ask(game, request, { signal, accept });
  if (!reply.ok) {
    return failed(`Build ${id} was not measured: ${reply.message}`);
  }
  const taken = take(reply.value);
  if (taken === null) {
    throw new Error(`the engine answered "${request.op}" with another shape`);
  }
  return { ok: true, value: taken };
};

/** The build as it is. */
export const baseOf = async (
  deps: EngineDeps,
  build: PobBuild,
): Promise<Result<Measurement, string>> => {
  const read = await asked(deps, build, {
    request: { op: 'measure', xml: build.xml, changes: [] },
    take: (value) => ('facts' in value ? value : null),
  });
  if (!read.ok) {
    return read;
  }
  const { outputs, facts } = read.value;
  return { ok: true, value: { outputs, facts } };
};

type Asks = {
  readonly base: Measurement;
  /** The whole map: one that stands twice counts twice. */
  readonly modifiers: readonly SettingModifier[];
  /** Those of them that are measured alone, each once. */
  readonly alone: readonly SettingModifier[];
};

const outputsOfEach = async (
  deps: EngineDeps,
  build: PobBuild,
  { base, alone }: Asks,
): Promise<Result<readonly Outputs[], string>> => {
  if (alone.length === 0) {
    return { ok: true, value: [] };
  }
  const probed = await asked(deps, build, {
    request: {
      ...{ op: 'probe', xml: build.xml, names: [...base.outputs.keys()] },
      probes: alone.map((modifier) => changesOf([modifier], base.facts.config)),
    },
    take: (value) => ('rows' in value && 'base' in value ? value : null),
    sameBase: (value) => sameOutputs(value.base, base.outputs),
  });
  if (!probed.ok) {
    return probed;
  }
  const each: Outputs[] = [];
  for (const row of probed.value.rows) {
    if (!row.ok) {
      return failed(`Path of Building did not take a modifier: ${row.message}`);
    }
    each.push(row.outputs);
  }
  return { ok: true, value: each };
};

type Whole = {
  readonly losses: Losses;
  /** The blocks with a line PoB does not read, or reads and has no modifier for. */
  readonly unread: readonly string[];
};

const wholeOf = async (
  deps: EngineDeps,
  build: PobBuild,
  { base, modifiers }: Asks,
): Promise<Result<Whole, string>> => {
  const changes = changesOf(modifiers, base.facts.config);
  const tried = await asked(deps, build, {
    request: { op: 'try', xml: build.xml, changes },
    take: (value) => ('notes' in value || 'refused' in value ? value : null),
    sameBase: (value) => 'refused' in value || sameOutputs(value.base.outputs, base.outputs),
  });
  if (!tried.ok) {
    return tried;
  }
  if ('refused' in tried.value) {
    return failed(`Path of Building did not take the map: ${tried.value.refused.message}`);
  }
  const { after, notes } = tried.value;
  return {
    ok: true,
    value: {
      losses: lossesOf(base, after.outputs),
      unread: [...notes.notRead, ...notes.noModel].map(({ of }) => of),
    },
  };
};

export type States = {
  /** One for each of `alone`, in their order. */
  readonly verdicts: readonly Verdict[];
  readonly whole: Losses;
};

/**
 * Each of `alone`, and the whole map at once. Only the state of the whole map says which line PoB does not read, so
 * both are asked together.
 */
export const statesOf = async (
  deps: EngineDeps,
  build: PobBuild,
  asks: Asks,
): Promise<Result<States, string>> => {
  const [each, whole] = await Promise.all([
    outputsOfEach(deps, build, asks),
    wholeOf(deps, build, asks),
  ]);
  if (!each.ok) {
    return each;
  }
  if (!whole.ok) {
    return whole;
  }
  const { losses, unread } = whole.value;
  const isUnread = (at: number): boolean =>
    asks.modifiers.some(
      ({ text }, place) => text === asks.alone[at]?.text && unread.includes(blockTitle(place)),
    );
  const verdicts = each.value.map((outputs, at): Verdict =>
    isUnread(at) ? { kind: 'not-measured' } : verdictOf(asks.base, outputs),
  );
  return { ok: true, value: { verdicts, whole: losses } };
};
