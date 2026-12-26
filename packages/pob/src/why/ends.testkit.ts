// One end of a question made by hand: the life of a corpus build from three groups of lines, put together by the code under test's own steps. Test code only.
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { basisOf } from '../answers/basis.ts';
import type { WithBasis } from '../answers/basis.ts';
import { valueOf } from '../answers/value.ts';
import type { ModifierType, OffLine, ReadLine } from '../engine/explain-request.ts';
import type { BuildFacts, PobValue } from '../engine/protocol.ts';
import type { WhyEnd } from './difference.ts';
import type { ExplainedStep, ExplainedTerm, Explanation, Proof } from './explanation.ts';
import { offLines } from './no-effect.ts';
import { sourcesOf } from './sources.ts';
import { readGroup } from './why.testkit.ts';

const REBUILT: Proof = { kind: 'rebuilt', takenAsIs: [] } as const;

type GroupId = 'flat' | 'inc' | 'rule';
const TYPES: Readonly<Record<GroupId, ModifierType>> = {
  flat: 'BASE',
  inc: 'INC',
  rule: 'FLAG',
} as const;

export const term = (
  kind: ExplainedTerm['kind'],
  value: ExplainedTerm['value'],
  over: Partial<ExplainedTerm> = {},
): ExplainedTerm => ({
  ...{ label: 'maximum life', kind, value, group: null, ask: null, from: 'lines' },
  ...over,
});

export const step = (
  value: ExplainedStep['value'],
  terms: readonly ExplainedTerm[],
  over: Partial<ExplainedStep> = {},
): ExplainedStep => ({
  ...{ output: 'Life', label: 'Life', value, before: value, joined: 'product', terms },
  ...over,
});

type EndParts = Partial<Pick<WhyEnd, 'label' | 'proof' | 'settled' | 'steps' | 'silent'>> & {
  readonly lines?: Partial<Readonly<Record<GroupId, readonly ReadLine[]>>>;
  readonly off?: readonly OffLine[];
  readonly life?: number;
  readonly facts?: Partial<BuildFacts>;
  readonly outputs?: Readonly<Record<string, PobValue>>;
  readonly notRead?: WhyEnd['read']['notRead'];
  /** PoB raised an error in this group. */
  readonly failed?: GroupId;
};

const sumOf = (lines: readonly ReadLine[]): number =>
  lines.reduce((sum, { value }) => sum + Number(value), 0);

/** A proven life of 1,000 with no lines, unless `parts` says otherwise. */
export const endOf = (parts: EndParts = {}): WhyEnd => {
  const { lines = {}, off = [], life = 1000, notRead = [], outputs = {}, failed } = parts;
  const state = corpusState('p2-flameblast');
  const facts = { ...state.facts, ...parts.facts };
  const groups = (['flat', 'inc', 'rule'] as const).map((id) => {
    const own = lines[id] ?? [];
    const group = readGroup(id, TYPES[id], { total: sumOf(own), lines: own });
    return id === failed
      ? ({ id, type: TYPES[id], failed: 'attempt to index a nil value' } as const)
      : { ...group, off: id === 'inc' ? off : [] };
  });
  const read = { groups, notRead };
  return {
    ...{ label: 'Life', value: valueOf(life), proof: REBUILT, settled: null },
    ...{ steps: [], silent: [] },
    ...parts,
    ...{ facts, read },
    outputs: new Map<string, PobValue>([
      ...state.outputs,
      ['Life', life],
      ...Object.entries(outputs),
    ]),
    sources: sourcesOf(read, { facts, options: [] }),
    off: offLines(read, { facts, options: [] }),
  };
};

/** The whole answer about one end, as the command puts it together. No source has a part, unless `over` says so. */
export const answerOf = (end: WhyEnd, over: Partial<Explanation> = {}): WithBasis<Explanation> => ({
  basis: basisOf(buildOf('poe2'), end.facts, corpusState('p2-flameblast').versions),
  numbers: {
    ...{ output: 'Life', label: end.label, unit: '', value: end.value, proof: end.proof },
    ...{ settled: end.settled, steps: end.steps, off: end.off, notRead: end.read.notRead },
    groups: [
      { id: 'flat', kind: 'flat', label: 'maximum life', total: 100 },
      { id: 'inc', kind: 'increased', label: 'maximum life', total: 40 },
      { id: 'rule', kind: 'fixed', label: 'Chaos Inoculation', total: true },
    ],
    sources: end.sources.map(({ source }) => ({ ...source, part: null, noPart: 'not asked' })),
    ...{ worth: [], pobText: [], moved: null },
    ...over,
  },
});
