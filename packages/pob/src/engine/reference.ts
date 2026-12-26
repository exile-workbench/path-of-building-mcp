// When two sets of outputs are the same (the corpus spec C4), and the build each new engine proves itself on (S41 R3).
import { parseJson, type Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import { ordinal } from '../builds/build-id.ts';
import type { EngineAnswer, Outputs, PobValue } from './protocol.ts';

/** What an engine has to read off one build before it takes a request. */
export type Reference = { readonly xml: string; readonly outputs: Outputs };
export type References = Readonly<Record<Game, Reference>>;

/** C4: of the larger of two numbers. */
const TOLERANCE = 1e-9;

// An infinite number equals itself alone: 1e-9 of it would take in every other one.
const isSame = (a: PobValue | undefined, b: PobValue | undefined): boolean =>
  Object.is(a, b) ||
  a === b ||
  (Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.abs(Number(a) - Number(b)) <=
      TOLERANCE * Math.max(Math.abs(Number(a)), Math.abs(Number(b))));

/** The names of the outputs that differ beyond C4, sorted. One that only one side has differs, from a 0 too. */
export const differingOutputs = (a: Outputs, b: Outputs): readonly string[] =>
  [...new Set([...a.keys(), ...b.keys()])]
    .filter((name) => !isSame(a.get(name), b.get(name)))
    .toSorted(ordinal);

/** C4's "equal", the one copy in the package. */
export const sameOutputs = (a: Outputs, b: Outputs): boolean => differingOutputs(a, b).length === 0;

/** What an engine's answer to its reference build has wrong, none = it is proven. An answer with no outputs is wrong. */
export const proofDifferences = (
  reference: Reference | undefined,
  answer: EngineAnswer,
): readonly string[] => {
  if (!answer.ok) {
    return [`no outputs at all (${answer.code})`];
  }
  return 'outputs' in answer.value && reference !== undefined
    ? differingOutputs(reference.outputs, answer.value.outputs)
    : ['no outputs at all'];
};

const FileSchema = z.strictObject({
  /** The id of the corpus build it is. */
  build: z.string(),
  outputs: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
});

// The corpus writes the three numbers JSON has no form for as these words.
const SPECIAL: Readonly<Record<string, number>> = {
  inf: Infinity,
  '-inf': -Infinity,
  nan: NaN,
} as const;

const referenceOf = (game: Game, read: (file: string) => string): Reference => {
  const file = `${game}.json`;
  const parsed = parseJson(read(file), FileSchema, 'Reference');
  if (!parsed.ok) {
    throw new Error(`the engine's reference file ${file} has another shape`);
  }
  const outputs = Object.entries(parsed.value.outputs);
  return {
    xml: read(`${game}.xml`),
    outputs: new Map(outputs.map(([name, value]) => [name, SPECIAL[String(value)] ?? value])),
  };
};

/** `read` answers the text of one file of the folder `lua/reference` beside the engine. */
export const readReferences = (read: (file: string) => string): References => ({
  poe1: referenceOf('poe1', read),
  poe2: referenceOf('poe2', read),
});
