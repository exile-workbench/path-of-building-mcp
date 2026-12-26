// The sides of a tried change for the tests of this folder: two states of the corpus, and facts with what a change touches. Test code only.
import { corpusState } from '../answers/answers.testkit.ts';
import type { CorpusState } from '../answers/answers.testkit.ts';
import type {
  BuildFacts,
  EquippedItem,
  ItemLine,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import { itemIdOf } from '../items/item-id.ts';
import type { Tried } from './breaks.ts';

export const notesWith = (over: Partial<TryNotes> = {}): TryNotes => ({
  ...{ notRead: [], noModel: [], conditions: [], carried: [], leftBehind: [] },
  ...{ assumed: [], removed: [], path: null, touched: [] },
  ...over,
});

const line = (text: string, section = 'explicit'): ItemLine => ({
  ...{ text, section, understood: true, marks: [] },
});

/** A worn item. A line is its text, or the text with the list of PoB it stands in. */
export const worn = (
  slot: string,
  lines: readonly (string | readonly [string, string])[],
  over: Partial<EquippedItem> = {},
): EquippedItem => ({
  ...{ slot, use: 'on', useCause: null, name: 'Doom Loop', base: 'Gold Ring', rarity: 'RARE' },
  ...{ type: 'Ring', subType: null, tags: [], itemLevel: 80, quality: null, sockets: [] },
  ...{ jewelSockets: 0, states: [], influences: [], weapon: null },
  requires: { level: 1, str: 0, dex: 0, int: 0 },
  id: itemIdOf(JSON.stringify([over.name, over.base, lines])),
  text: lines.map((each) => (typeof each === 'string' ? each : each[0])).join('\n'),
  lines: lines.map((each) => (typeof each === 'string' ? line(each) : line(...each))),
  ...over,
});

export const groupWith = (gems: readonly string[], over: Partial<SkillGroup> = {}): SkillGroup => ({
  ...{ position: 1, label: '', enabled: true, inFullDps: false, slot: null, grantedBy: null },
  ...{ weaponSets: null, skills: gems, effects: gems, mainActiveSkill: 1 },
  gems: gems.map((name) => ({
    ...{ name, support: false, enabled: true, level: 20, quality: 0, count: 1 },
  })),
  ...over,
});

type Side = {
  readonly facts?: Partial<BuildFacts>;
  readonly outputs?: Readonly<Record<string, PobValue>>;
};

/** A state with other facts. An output is given only where the corpus has no pair that shows the case. */
export const withSide = (state: CorpusState, { facts = {}, outputs = {} }: Side): CorpusState => ({
  ...state,
  facts: { ...state.facts, ...facts },
  outputs: new Map([...state.outputs, ...Object.entries(outputs)]),
});

/** What the engine said, and the changes where a test is about them. */
type Told = Partial<TryNotes> & Partial<Pick<Tried, 'changes'>>;

export const triedFrom = (
  base: CorpusState,
  after: CorpusState,
  { changes = [], ...notes }: Told = {},
): Tried => ({ base, after, changes, notes: notesWith(notes) });

/** A build of the corpus and one of its cases. */
export const triedCase = (id: string, caseId: string, notes: Told = {}): Tried =>
  triedFrom(corpusState(id), corpusState(id, caseId), notes);

/** The same pair the other way round: the change taken back. */
export const backFrom = (id: string, caseId: string, notes: Told = {}): Tried =>
  triedFrom(corpusState(id, caseId), corpusState(id), notes);
