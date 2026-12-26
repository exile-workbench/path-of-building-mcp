// From a caller's words to candidates that can be measured (S41 R5 to R7, R10, R23): the names are looked up here, what only the loaded build can answer is asked of the engine. A candidate that cannot be keeps its reason and stops no other.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { AskedChange, AskedList } from '../changes/change.ts';
import { nameIndexOf } from '../changes/names.ts';
import { resolveChanges } from '../changes/resolve.ts';
import type { Resolving } from '../changes/resolve.ts';
import type {
  BuildFacts,
  ListRow,
  NamedList,
  OpenCandidate,
  OpenChange,
} from '../engine/protocol.ts';
import type { ChangeRefusal } from '../engine/try-notes.ts';
import type { ItemStore } from '../items/items.ts';
import type { Candidate } from '../measure/measure.ts';
import { configOptions, list, measure, names } from './ask-engine.ts';
import type { AskedBuild } from './ask-engine.ts';
import type { Call } from './command.ts';
import { heldBuild } from './held-build.ts';
import type { Read } from './held-build.ts';
import { listOf } from './words.ts';

/** A candidate that has its name. */
type Named = { readonly name: string; readonly changes: readonly AskedChange[] };

/** How many candidates one request makes whole. One with an open change behind another costs a load, so a single call never waits long behind it. */
const PER_REQUEST = 25;
const NAMES_SHOWN = 20;

export const refusalOf = ({
  code,
  message,
  names: closest = [],
}: Extract<Candidate, { readonly refused: unknown }>['refused'] | ChangeRefusal): Refusal => ({
  code,
  message: `${message}.`.replace(/\.\.$/u, '.'),
  ...(closest.length === 0 ? {} : { hint: listOf(closest.slice(0, NAMES_SHOWN)) }),
});

const REPLACE_IN_LIST = 'name the one to take out in `list.replace`';
const REPLACE_IN_CHANGE =
  'name the one to take out in `replace` of the change and the new gem in `with` instead of `add`';

/** A full group has room once a gem goes: its gems are told with the argument that takes one out (S41 R8). */
const withWayOut = (refused: ChangeRefusal, argument: string): ChangeRefusal =>
  refused.code === 'group-full' && refused.names !== undefined
    ? { ...refused, names: [`${argument}: ${refused.names.join(', ')}`] }
    : refused;

const refusedCandidate = (name: string, { code, message, hint }: Refusal): Candidate => ({
  name,
  refused: { code, message, ...(hint === undefined ? {} : { names: [hint] }) },
});

const lookupOf = async (
  build: AskedBuild,
  facts: BuildFacts,
  call: Call,
): Promise<Result<Pick<Resolving, 'facts' | 'names'>, Refusal>> => {
  const { treeVersion } = facts.identity;
  const key = `${build.game} ${treeVersion}`;
  const held = call.namesHeld.get(key);
  if (held !== undefined) {
    return { ok: true, value: { facts, names: held } };
  }
  const found = await names(build, treeVersion, call);
  if (!found.ok) {
    return found;
  }
  const index = nameIndexOf(found.value);
  call.namesHeld.set(key, index);
  return { ok: true, value: { facts, names: index } };
};

/** Whole rows for the open ones, in their order. A request that fails is asked again row by row, so one row takes no other with it. */
const wholeRows = async (
  build: AskedBuild,
  open: readonly OpenCandidate[],
  call: Call,
): Promise<readonly Candidate[]> => {
  const reply = await list(build, { candidates: open }, call);
  if (reply.ok) {
    if ('refused' in reply.value) {
      const error = refusalOf(reply.value.refused);
      return open.map(({ name }) => refusedCandidate(name, error));
    }
    return reply.value.rows.map((row) =>
      'refused' in row ? { ...row, refused: withWayOut(row.refused, REPLACE_IN_CHANGE) } : row,
    );
  }
  const { error } = reply;
  if (open.length === 1 || error.code === 'off') {
    return open.map(({ name }) => refusedCandidate(name, error));
  }
  const alone = await Promise.all(open.map(async (each) => wholeRows(build, [each], call)));
  return alone.flat();
};

const chunksOf = <T>(all: readonly T[]): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(all.length / PER_REQUEST) }, (_, at) =>
    all.slice(at * PER_REQUEST, (at + 1) * PER_REQUEST),
  );

/** The build after changes whose last one switches sets: what the words behind it are looked up in. */
const afterSwitch = async (
  build: AskedBuild,
  changes: readonly OpenChange[],
  call: Call,
): ReturnType<Resolving['switched']> => {
  const [row] = await wholeRows(build, [{ name: 'the switch of sets', changes }], call);
  if (row === undefined) {
    throw new Error('the engine answered no row for a switch of sets');
  }
  if ('refused' in row) {
    const { code, message, names: hints = [] } = row.refused;
    return {
      ok: false,
      error: { code, message, ...(hints.length === 0 ? {} : { hint: listOf(hints) }) },
    };
  }
  const after = await measure(build, row.changes, call);
  return after.ok ? lookupOf(build, after.value.facts, call) : after;
};

/** Another held build as PoB saves it. A text PoB did not write itself can name passives it drops. */
const savedByPob = async (id: string, call: Call): ReturnType<Resolving['other']> => {
  const build = await heldBuild(id, call);
  if (!build.ok) {
    return build;
  }
  // With no change the engine answers the text it got. This one switches no set, so PoB saves the build as it is.
  const saved = await measure(build.value, [{ kind: 'sets' }], call);
  if (!saved.ok) {
    return saved;
  }
  const { xml, facts } = saved.value;
  return { ok: true, value: { game: build.value.game, sets: facts.sets, xml } };
};

const resolvingOf = async (
  { build, measured: { facts } }: Pick<Read, 'build' | 'measured'>,
  call: Call,
): Promise<Result<Resolving, Refusal>> => {
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const lookup = await lookupOf(build, facts, call);
  // The stages of one guide are often asked together: one save of it serves them all.
  const others = new Map<string, ReturnType<typeof savedByPob>>();
  return lookup.ok
    ? {
        ok: true,
        value: {
          ...lookup.value,
          game: build.game,
          options: options.value,
          items: call.items,
          switched: async (changes) => afterSwitch(build, changes, call),
          other: async (id) => {
            const saved = others.get(id) ?? savedByPob(id, call);
            others.set(id, saved);
            return saved;
          },
        },
      }
    : lookup;
};

/** The items a call names, for `pin`: none of them may go while it is at work (R5). */
export const itemIdsOf = (
  changes: readonly AskedChange[],
  { idOf }: Pick<ItemStore, 'idOf'>,
): readonly string[] =>
  changes.flatMap((change) => {
    if (change.kind !== 'item') {
      return [];
    }
    return ['text' in change ? idOf(change.text) : change.id];
  });

/** One candidate to measure for each asked one, in their order (R7). Refused whole only when the build itself cannot be read. */
export const resolveCandidates = async (
  read: Pick<Read, 'build' | 'measured'>,
  asked: readonly Named[],
  call: Call,
): Promise<Result<readonly Candidate[], Refusal>> => {
  const resolving = await resolvingOf(read, call);
  if (!resolving.ok) {
    return resolving;
  }
  const open = await Promise.all(
    asked.map(async ({ name, changes }) => ({
      name,
      changes: await resolveChanges(changes, resolving.value),
    })),
  );
  const fitting = open.flatMap(({ name, changes }) =>
    changes.ok ? [{ name, changes: changes.value }] : [],
  );
  const whole = await Promise.all(
    chunksOf(fitting).map(async (chunk) => wholeRows(read.build, chunk, call)),
  );
  const made = whole.flat()[Symbol.iterator]();
  return {
    ok: true,
    value: open.map(({ name, changes }) => {
      if (!changes.ok) {
        return refusedCandidate(name, changes.error);
      }
      const { value } = made.next();
      if (value === undefined) {
        throw new Error('the engine answered fewer candidates than it was asked for');
      }
      return value;
    }),
  };
};

/** The words of a list are those of a change, so they are looked up as one. */
const placeIn = async <K extends OpenChange['kind']>(
  change: AskedChange,
  kind: K,
  resolving: Resolving,
): Promise<Result<Extract<OpenChange, { readonly kind: K }>, Refusal>> => {
  const found = await resolveChanges([change], resolving);
  if (!found.ok) {
    return found;
  }
  const [first] = found.value;
  const isOfKind = (
    each: OpenChange | undefined,
  ): each is Extract<OpenChange, { readonly kind: K }> => each?.kind === kind;
  if (!isOfKind(first)) {
    throw new Error(`a change of the kind ${change.kind} was resolved to another kind`);
  }
  return { ok: true, value: first };
};

const supportsOf = async (
  { skill, replace }: Extract<AskedList, { readonly list: 'supports' }>,
  resolving: Resolving,
): Promise<Result<NamedList, Refusal>> => {
  if (replace === undefined) {
    const found = await placeIn({ kind: 'main-skill', skill }, 'main-skill', resolving);
    return found.ok ? { ok: true, value: { list: 'supports', group: found.value.group } } : found;
  }
  const found = await placeIn({ kind: 'gem', skill, remove: replace }, 'gem', resolving);
  return found.ok
    ? { ok: true, value: { list: 'supports', group: found.value.group, replace: found.value.gem } }
    : found;
};

const namedListOf = async (
  asked: AskedList,
  resolving: Resolving,
): Promise<Result<NamedList, Refusal>> => {
  const slotOf = async (slot: string): Promise<Result<string, Refusal>> => {
    const found = await placeIn({ kind: 'empty', slot }, 'empty', resolving);
    return found.ok ? { ok: true, value: found.value.slot } : found;
  };
  switch (asked.list) {
    case 'anoints': {
      const slot = await slotOf(asked.slot ?? 'Amulet');
      return slot.ok
        ? { ok: true, value: { list: 'anoints', slot: slot.value, line: asked.line ?? 1 } }
        : slot;
    }
    case 'runes': {
      const slot = await slotOf(asked.slot);
      return slot.ok
        ? { ok: true, value: { list: 'runes', slot: slot.value, socket: asked.socket } }
        : slot;
    }
    case 'items':
    case 'uniques': {
      const slot = await slotOf(asked.slot);
      return slot.ok ? { ok: true, value: { list: asked.list, slot: slot.value } } : slot;
    }
    case 'supports':
      return supportsOf(asked, resolving);
    case 'passives': {
      const { within, small, weaponSet = 0, attribute } = asked;
      const types = small === true ? 'all' : 'notables and keystones';
      return {
        ok: true,
        value: {
          ...{ list: 'passives', within, types, weaponSet },
          ...(attribute === undefined ? {} : { attribute }),
        },
      };
    }
  }
};

type ListedRows = { readonly candidates: readonly ListRow[]; readonly note: string | null };

const SHORTER =
  'a smaller `within` takes passives nearer to the tree alone, without `small` only notables and keystones are listed';

const listRefusal = ({ code, message, hint }: Refusal): Refusal => {
  const said = hint ?? (code === 'too-many' ? SHORTER : null);
  return {
    code,
    message: `${message.charAt(0).toUpperCase()}${message.slice(1)} Nothing was measured.`,
    ...(said === null ? {} : { hint: said }),
  };
};

/** The rows of a list by name, made once by one engine (R23), or why there is no such list on this build. */
export const listCandidates = async (
  read: Pick<Read, 'build' | 'measured'>,
  asked: AskedList,
  call: Call,
): Promise<Result<ListedRows, Refusal>> => {
  const resolving = await resolvingOf(read, call);
  if (!resolving.ok) {
    return resolving;
  }
  const named = await namedListOf(asked, resolving.value);
  if (!named.ok) {
    return named;
  }
  const listed = await list(read.build, named.value, call);
  if (!listed.ok) {
    return listed;
  }
  return 'refused' in listed.value
    ? {
        ok: false,
        error: listRefusal(refusalOf(withWayOut(listed.value.refused, REPLACE_IN_LIST))),
      }
    : { ok: true, value: { candidates: listed.value.rows, note: listed.value.note } };
};
