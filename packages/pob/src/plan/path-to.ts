// The path of a plan to one passive (S45 R3, R4, D-S45-3): S41 R10's one path, measured whole, and each of its prefixes, so each node shows what it added.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PassiveWord } from '../changes/change.ts';
import { names } from '../commands/ask-engine.ts';
import { refusalOf, resolveCandidates } from '../commands/candidates.ts';
import { refuse } from '../commands/command.ts';
import type { Call } from '../commands/command.ts';
import type { Attribute, TakenPassive, PassiveWeaponSet } from '../engine/taken-passive.ts';
import type { NamedPassive } from '../engine/try-notes.ts';
import type { Row, RowNumber } from '../measure/row.ts';
import type { By } from '../measure/score.ts';
import { addedOf, rowsOn } from './steps.ts';
import type { Added, ListWords, State, Whole } from './steps.ts';

export type PathNode = NamedPassive & {
  /** PoE2: what an attribute passive on the path was measured with. Null for any other. */
  readonly attribute: Attribute | null;
  /** The weapon set it counts for, 0 = both. */
  readonly weaponSet: PassiveWeaponSet;
  /** The score of the path up to it minus the path up to the node before (D-S45-3). Null where one has no number. */
  readonly share: RowNumber | null;
  /** Why the path up to it has no number, null when it has one. */
  readonly why: string | null;
};

export type PathPlan =
  | {
      readonly kind: 'to';
      readonly target: NamedPassive;
      readonly nodes: readonly PathNode[];
      /** The whole path, measured as one state against the build as it was. */
      readonly whole: Whole;
    }
  | { readonly kind: 'allocated already'; readonly target: NamedPassive };

type Asked = Pick<ListWords, 'attribute' | 'weaponSet'> & {
  readonly to: PassiveWord;
  readonly by: By | undefined;
};

const isAsked = (to: PassiveWord, { id, name }: NamedPassive): boolean =>
  typeof to === 'number' ? id === to : name.toLowerCase() === to.trim().toLowerCase();

const shareOf = (before: Row | null, row: Row): RowNumber | null => {
  const from = before === null ? 0 : before.score;
  const { score } = row;
  return typeof from === 'number' && typeof score === 'number' ? score - from : null;
};

const attributeOf = ({ as }: TakenPassive): Attribute | null =>
  as !== undefined && 'attribute' in as ? as.attribute : null;

/** S41 R10's path to the target, made whole by the engine, or why there is none (S41 R6). */
const pathOf = async (
  held: State,
  { to, attribute, weaponSet }: Asked,
  call: Call,
): Promise<Result<Added, Refusal>> => {
  const asked = {
    ...({ kind: 'passive', add: to } as const),
    ...(attribute === undefined ? {} : { attribute }),
    ...(weaponSet === undefined ? {} : { weaponSet }),
  };
  const made = await resolveCandidates(
    held,
    [{ name: `the path to ${String(to)}`, changes: [asked] }],
    call,
  );
  if (!made.ok) {
    return made;
  }
  const [candidate] = made.value;
  if (candidate === undefined) {
    throw new Error('the path to a passive gave no candidate');
  }
  if ('refused' in candidate) {
    return { ok: false, error: refusalOf(candidate.refused) };
  }
  const added = addedOf(candidate.changes);
  if (added === null) {
    throw new Error('the path to a passive was made whole without its path');
  }
  return { ok: true, value: added };
};

/** The path to `to` with each node's share, or the target as allocated already, with no measurement. */
export const pathTo = async (
  held: State,
  asked: Asked,
  call: Call,
): Promise<Result<PathPlan, Refusal>> => {
  const { facts } = held.measured;
  const allocated = facts.passives.allocated.find((each) => isAsked(asked.to, each));
  if (allocated !== undefined) {
    const { id, name } = allocated;
    return { ok: true, value: { kind: 'allocated already', target: { id, name } } };
  }
  const added = await pathOf(held, asked, call);
  if (!added.ok) {
    return added;
  }
  const known = await names(held.build, facts.identity.treeVersion, call);
  if (!known.ok) {
    return known;
  }
  const byId = new Map(known.value.passives.map((each) => [each.id, each]));
  const target = byId.get(added.value.path.at(-1)?.id ?? Number.NaN);
  if ((target?.ascendancy ?? null) !== null) {
    return refuse(
      'bad-arguments',
      `${target?.name ?? 'The passive'} is an ascendancy passive: their points are another pool, which \`plan\` does not spend. Nothing was measured.`,
      '`rank` with `candidates` measures ascendancy passives',
    );
  }
  return measuredPath(held, { added: added.value, byId, by: asked.by }, call);
};

type Known = ReadonlyMap<number, NamedPassive>;

/** Each prefix of the path measured on the held build: the last is the whole path (R3). */
const measuredPath = async (
  held: State,
  { added, byId, by }: { readonly added: Added; readonly byId: Known; readonly by: By | undefined },
  call: Call,
): Promise<Result<PathPlan, Refusal>> => {
  const { path, weaponSet } = added;
  const nameOf = (id: number): string => byId.get(id)?.name ?? `passive ${String(id)}`;
  const candidates = path.map((node, at) => ({
    ...{ name: `the path up to ${nameOf(node.id)}`, marks: [] },
    changes: [{ ...added, path: path.slice(0, at + 1) }],
  }));
  const done = await rowsOn(held, { candidates, by }, call);
  if (!done.ok) {
    return done;
  }
  const { rows, ruler, recordNotes } = done.value;
  // The engine names each passive of a path it took, the names list only those it knows by name.
  const told = new Map(
    rows.flatMap(({ path: taken }) => taken ?? []).map((each) => [each.id, each.name]),
  );
  const nodeName = (id: number): string => byId.get(id)?.name ?? told.get(id) ?? nameOf(id);
  const nodes = path.map((node, at): PathNode => {
    const row = rows[at];
    if (row === undefined) {
      throw new Error('the prefixes of a path gave fewer rows than nodes');
    }
    return {
      ...{ id: node.id, name: nodeName(node.id), attribute: attributeOf(node), weaponSet },
      share: shareOf(rows[at - 1] ?? null, row),
      why: row.reason?.message ?? null,
    };
  });
  const [row, last] = [rows.at(-1), path.at(-1)];
  if (row === undefined || last === undefined) {
    throw new Error('a path to a passive gave no row');
  }
  return {
    ok: true,
    value: {
      ...{ kind: 'to', target: { id: last.id, name: nodeName(last.id) }, nodes },
      whole: { row, ruler, notes: recordNotes },
    },
  };
};
