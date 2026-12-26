// What `compare` puts on the first build, a piece at a time (S43 R37): what differs, with the two hands of a set together where a weapon does not go in alone.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { ConfigDifferences } from '../compare/basis.ts';
import { withBothHands } from '../compare/item-pieces.ts';
import type { Pieces } from '../compare/piece.ts';
import { piecesOf } from '../compare/pieces.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { probe } from './ask-engine.ts';
import { resolveCandidates } from './candidates.ts';
import type { Call } from './command.ts';
import type { Read } from './held-build.ts';

// Path of Building is asked whether a weapon goes into its hand alone, no rule of ours says it.
/** The pieces with a weapon that fits by itself on its own, and both hands together where one does not. */
const settledHands = async (
  found: Pieces,
  read: Pick<Read, 'build' | 'measured'>,
  call: Call,
): Promise<Result<Pieces, Refusal>> => {
  const hands = found.pieces.flatMap((piece) =>
    piece.bothHands !== undefined && 'changes' in piece ? [piece] : [],
  );
  if (hands.length === 0) {
    return { ok: true, value: found };
  }
  const made = await resolveCandidates(read, hands, call);
  if (!made.ok) {
    return made;
  }
  const whole = made.value.flatMap((candidate) => ('changes' in candidate ? [candidate] : []));
  const probes = whole.map(({ changes }) => changes);
  const tried = await probe(read.build, { probes, names: ['Life'] }, call);
  if (!tried.ok) {
    return tried;
  }
  const fitting = new Set(
    whole.filter((_, at) => tried.value.rows[at]?.ok === true).map(({ name }) => name),
  );
  return { ok: true, value: withBothHands(found, ({ name }) => fitting.has(name)) };
};

type Differing = {
  readonly first: PobBuild;
  readonly other: PobBuild;
  readonly stage: string | undefined;
  readonly withPieces: 'yes' | 'no';
  /** What the pieces are put on. */
  readonly read: Pick<Read, 'build' | 'measured'>;
  readonly myFacts: BuildFacts;
  readonly theirFacts: BuildFacts;
  readonly config: ConfigDifferences;
};

/** The pieces, null when none is asked for. */
export const askedPieces = async (
  { withPieces, first, other, stage, read, myFacts, theirFacts, config }: Differing,
  call: Call,
): Promise<Result<Pieces | null, Refusal>> => {
  if (withPieces === 'no') {
    return { ok: true, value: null };
  }
  const from = { id: other.id, facts: theirFacts, ...(stage === undefined ? {} : { stage }) };
  const found = piecesOf(first.game, myFacts, { other: from, config: config.real });
  return await settledHands(found, read, call);
};
