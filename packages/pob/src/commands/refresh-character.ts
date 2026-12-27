// The daemon's own import of the character he plays: `load`'s import with the main skill and the config of the standing or the earlier state, held as `auto` outside his 200 builds once all of it is made, and which older ones of the same character it stands for.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { MeasuredOutputs, PobBuild } from '../builds/build.ts';
import type { BuildStore } from '../builds/build-store.ts';
import { poolAsking } from '../engine/guarded-pool.ts';
import { lineIdOf } from '../lines/line-id.ts';
import type { OfLine } from '../lines/line-store.ts';
import type { Call } from './command.ts';
import { stored } from './held-build.ts';
import { importOf } from './load-import.ts';

export type RefreshAsk = {
  readonly name: string;
  /** Resolves once nothing of his is asked for: awaited before each request to an engine. */
  readonly idle: (signal: AbortSignal) => Promise<void>;
};

export type Refreshed = {
  /** The older `auto` builds of the same character. */
  readonly older: readonly string[];
  /** Lets them go: the caller waits until nothing measures on one. */
  readonly dropOlder: () => Promise<void>;
};

const lineOf = ({ id, game, xml }: Pick<PobBuild, 'id' | 'game' | 'xml'>): string =>
  lineIdOf({ game, xml, file: null, buildId: id });

/** The store as the import sees it: what it puts stands here alone until `keep`. */
const stagedOver = (builds: BuildStore, nowMs: () => number) => {
  const made = new Map<string, PobBuild>();
  const staged: BuildStore = {
    ...builds,
    put: async (input) => {
      const before = await builds.get(input.id);
      const build = { ...input, loadedAtMs: nowMs(), measured: before?.measured ?? null };
      made.set(build.id, build);
      return build;
    },
    setMeasured: async (id, measured: MeasuredOutputs) => {
      const build = made.get(id);
      if (build === undefined) {
        return builds.setMeasured(id, measured);
      }
      made.set(id, { ...build, measured });
      return true;
    },
    get: async (id) => made.get(id) ?? builds.get(id),
    list: async () => [...made.values(), ...(await builds.list())],
  };
  const keep = async (): Promise<readonly PobBuild[]> => {
    // An earlier build that is held no more was put to be read alone.
    const kept = [...made.values()].filter(({ source }) => source.kind !== 'xml');
    await builds.putAuto(kept);
    for (const { id, measured } of kept) {
      if (measured !== null) {
        await builds.setMeasured(id, measured);
      }
    }
    return kept;
  };
  return { staged, keep };
};

/** It may hold his choice, so nothing is imported without it. A broken file will never say it. */
const readable = <T>(found: OfLine<T>): OfLine<T> => {
  if (found.kind === 'unreadable') {
    throw new Error(found.reason);
  }
  return found;
};

/**
 * As the daemon's own work: his commands go before its requests, and no line file and no loaded character is told of it, so
 * an import an hour pushes nothing of his out of them.
 */
const ownCall = (call: Call, idle: RefreshAsk['idle'], builds: BuildStore): Call => ({
  ...call,
  builds,
  runId: call.newRunId(),
  characterLoading: () => () => undefined,
  engines: poolAsking(call.engines, async (game, request, o) => {
    await idle(call.signal);
    return call.engines.ask(game, request, o);
  }),
  history: {
    joined: async () => Promise.resolve(),
    named: async () => Promise.resolve(),
    lineFor: async (build) => Promise.resolve({ ok: true, value: lineOf(build) }),
  },
  lines: {
    ...call.lines,
    join: async (build) => Promise.resolve({ ok: true, value: lineOf(build) }),
    earlier: async (line) => readable(await call.lines.earlier(line)),
  },
  states: { ...call.states, get: async (line) => readable(await call.states.get(line)) },
});

const olderOf = async (
  made: readonly PobBuild[],
  builds: BuildStore,
): Promise<readonly string[]> => {
  const ids = new Set(made.map(({ id }) => id));
  const lines = new Set(made.map(lineOf));
  const older: string[] = [];
  for (const { id, auto } of await builds.list()) {
    const build = auto === true && !ids.has(id) ? await builds.get(id) : null;
    if (build !== null && lines.has(lineOf(build))) {
      older.push(id);
    }
  }
  return older;
};

/** Nothing is held of it when it is refused or its signal aborts, its earlier state included. */
export const refreshCharacter = async (
  { name, idle }: RefreshAsk,
  call: Call,
): Promise<Result<Refreshed, Refusal>> => {
  const { staged, keep } = stagedOver(call.builds, call.clock.nowMs);
  const done = await importOf(
    { kind: 'character', name, game: 'poe2', fresh: false, parts: ['options', 'main-skill'] },
    ownCall(call, idle, staged),
    { step: () => undefined, ready: () => undefined },
  );
  if (!done.ok) {
    return done;
  }
  const { proposed } = done.value;
  if (!proposed.ok) {
    return proposed;
  }
  return stored(async () => {
    const older = await olderOf(await keep(), call.builds);
    return { older, dropOlder: async () => call.builds.dropAuto(older) };
  });
};
