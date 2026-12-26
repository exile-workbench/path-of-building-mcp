// Test kit of `try` and `list` on a real engine: the answer or its refusal, and every corpus case of a kind asked as a `try`.
// Test code only: nothing in the package imports it.
import { join } from 'node:path';
import { z } from 'zod';
import { corpusBuilds } from '../../../tools/pob-corpus/src/builds.ts';
import type { EngineAnswer, Measurement, Tried } from '../src/engine/protocol.ts';
import type { ChangeRefusal, TryNotes } from '../src/engine/try-notes.ts';
import {
  changesOf,
  expectedOutputs,
  outputDifferences,
  xmlOf,
  type Ask,
  type AskRaw,
  type Vendor,
  type WithEngine,
} from './corpus.testkit.ts';

/** The Lua file with the kinds that go wrong on purpose and the lists that count. */
export const brokenKinds = (): string => join(import.meta.dirname, 'broken-kinds.lua');

type Told = {
  readonly base: Measurement;
  readonly after: Measurement;
  readonly notes: TryNotes;
};

const valueOf = <Op extends 'try' | 'list'>(answer: EngineAnswer<Op>) => {
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

/** The two measurements and the notes of a `try`, or an error that holds the refusal. */
export const toldOf = (answer: EngineAnswer<'try'>): Told => {
  const value: Tried = valueOf(answer);
  if ('refused' in value) {
    throw new Error(`${value.refused.code}: ${value.refused.message}`);
  }
  return value;
};

/** Why a `try` took no change, or an error when it took it. */
export const refusalOf = (answer: EngineAnswer<'try'>): ChangeRefusal => {
  const value: Tried = valueOf(answer);
  if (!('refused' in value)) {
    throw new Error('the change was taken');
  }
  return value.refused;
};

/** What the list `name` of broken-kinds.lua tells: the engine's loads and rebuilds since the last time, Lua's memory, or its answers to texts no host writes. */
export const noteOf = async (
  askRaw: AskRaw,
  name: 'counts' | 'heap' | 'literals',
): Promise<string> => {
  const answer = await askRaw({ op: 'list', xml: xmlOf('p2-made-two-sets'), ask: { list: name } });
  return z.object({ value: z.object({ note: z.string() }) }).parse(answer).value.note;
};

const compareBuild = async (ask: Ask, id: string): Promise<readonly (readonly string[])[]> => {
  const xml = xmlOf(id);
  const { facts } = toldOf(await ask({ op: 'try', xml, changes: [] })).base;
  const cases = corpusBuilds().find((build) => build.id === id)?.cases ?? [];
  const found: (readonly string[])[] = [];
  for (const wanted of cases) {
    const changes = changesOf(wanted, facts);
    if (changes.length > 0) {
      const { base, after } = toldOf(await ask({ op: 'try', xml, changes }));
      const wrong = [
        ...outputDifferences(expectedOutputs(id), base.outputs).map((line) => `base ${line}`),
        ...outputDifferences(expectedOutputs(id, wanted.id), after.outputs),
      ];
      found.push(wrong.map((line) => `${id}, ${wanted.id}: ${line}`));
    }
  }
  return found;
};

/**
 * Asks every corpus case the engine has a change for as a `try`, all on the engine `on` hands out: the number of cases, and each
 * difference of a base or a changed state from its expected file.
 */
export const compareTries = async (
  on: WithEngine,
  vendor: Vendor,
): Promise<{ readonly cases: number; readonly wrong: readonly string[] }> =>
  await on(vendor, async (ask) => {
    const found: (readonly string[])[] = [];
    for (const { id } of corpusBuilds().filter((build) => build.vendor === vendor)) {
      found.push(...(await compareBuild(ask, id)));
    }
    return { cases: found.length, wrong: found.flat() };
  });
