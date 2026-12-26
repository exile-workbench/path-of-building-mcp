// Turns a caller's words into the changes the engine is asked for (S41 R5a to R7): every name becomes an id, or the change is refused with the closest three. What needs the tree, the sockets or the groups stays open for `fix` in the engine.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { refuse } from '../commands/command.ts';
import { resolveSkill } from '../commands/skills.ts';
import type { ActiveSkill } from '../commands/skills.ts';
import { resolveSets, resolveStage } from '../commands/stages.ts';
import { firstOf } from '../commands/words.ts';
import { closest } from '../config/closest.ts';
import { checkChange } from '../config/options.ts';
import type { BuildFacts, ConfigOption, OpenChange } from '../engine/protocol.ts';
import type { ItemStore } from '../items/items.ts';
import type { AskedChange, PassiveWord } from './change.ts';
import { folded } from './names.ts';
import type { Catalog, Entry, NameIndex } from './names.ts';
import { resolveBuildKind } from './resolve-build-kinds.ts';
import type { BuildKindReaders } from './resolve-build-kinds.ts';

const OFFERED = 3;
/** How many things of one name a refusal lists: 305 passives of the tree `1_0` are called Attribute. */
const SHARED_SHOWN = 20;
const ANOINTED = 'Amulet';

/** What the words are looked up in. `names` are those of the facts' tree version. */
type Lookup = { readonly facts: BuildFacts; readonly names: NameIndex };

export type Resolving = Lookup & {
  readonly game: Game;
  readonly options: readonly ConfigOption[];
  readonly items: Pick<ItemStore, 'put' | 'find'>;
  /**
   * The build after `changes`, whose last one switches sets: its tree, groups and items are other ones. Asked only when
   * a later change of the list needs them.
   */
  readonly switched: (changes: readonly OpenChange[]) => Promise<Result<Lookup, Refusal>>;
  /** Another held build, for the kind `tree`. */
  readonly other: BuildKindReaders['other'];
};

/** Where one change is resolved. */
type At = Resolving & {
  readonly before: readonly AskedChange[];
  /** A switch of sets stands before it, so an id of `show` points to something else. */
  readonly idsMoved: boolean;
};

type Kind = AskedChange['kind'];
type AskedBy<K extends Kind> = Extract<AskedChange, { readonly kind: K }>;
type Resolved = Result<OpenChange, Refusal>;

const ok = (value: OpenChange): Resolved => ({ ok: true, value });

const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');

const entryText = ({ id, note }: Entry<PassiveWord>): string =>
  note === '' ? String(id) : `${String(id)} (${note})`;

/** The entries an id or a name means. An id counts as it is written, a name in any case. */
const meant = <Id extends PassiveWord>(
  { byId, byName }: Catalog<Id>,
  asked: PassiveWord,
): readonly Entry<Id>[] => {
  const held = byId.get(String(asked));
  return held === undefined ? (byName.get(folded(String(asked))) ?? []) : [held];
};

const closestText = <Id extends PassiveWord>(
  { names, byId }: Catalog<Id>,
  asked: PassiveWord,
): string => {
  if (typeof asked === 'string') {
    return `the closest ones: ${quoted(closest(asked, names, OFFERED))}`;
  }
  const ids = closest(String(asked), [...byId.keys()], OFFERED);
  const named = ids.map((id) => `${id} "${byId.get(id)?.name ?? ''}"`);
  return `the closest ids: ${named.join(', ')}`;
};

type Words = {
  readonly code: Refusal['code'];
  /** For example 'passive'. */
  readonly thing: string;
  /** Who does not know it. */
  readonly where: string;
  /** Said after the closest ones. */
  readonly more?: string;
  /** Said after a list of one name that was cut: how to get the rest. */
  readonly rest?: string;
};

const pick = <Id extends PassiveWord>(
  catalog: Catalog<Id>,
  asked: PassiveWord,
  { code, thing, where, more = '', rest = '' }: Words,
): Result<Entry<Id>, Refusal> => {
  const found = meant(catalog, asked);
  const [first] = found;
  if (first === undefined) {
    const named = typeof asked === 'number' ? `with the id ${String(asked)}` : `"${asked}"`;
    const hint = `${closestText(catalog, asked)}${more}`;
    return refuse(code, `${where} has no ${thing} ${named}.`, hint);
  }
  if (found.length === 1) {
    return { ok: true, value: first };
  }
  const ids = firstOf(found.map(entryText), SHARED_SHOWN);
  return refuse(
    'name-shared',
    `${String(found.length)} ${thing}s are called "${first.name}".`,
    `name one by its id: ${ids}${found.length > SHARED_SHOWN ? rest : ''}`,
  );
};

const PASSIVE_WORDS = {
  code: 'unknown-passive',
  thing: 'passive',
  where: 'The passive tree of this build',
  rest: '. `rank` with the list `passives` and `small` true names those near the tree with their ids',
} as const satisfies Words;

const RUNE_WORDS = {
  code: 'unknown-rune',
  thing: 'rune',
  where: 'Path of Building',
  more: '. null empties the socket',
} as const satisfies Words;

const GEM_WORDS = {
  code: 'unknown-gem',
  thing: 'gem',
  where: 'Path of Building',
} as const satisfies Words;
const GEM_LEVEL = '. The name stands alone: a level goes in `level`, a quality in `quality`';

const gemOf = ({ names }: At, asked: string): Result<Entry<string>, Refusal> =>
  pick(names.gems, asked, /\d/u.test(asked) ? { ...GEM_WORDS, more: GEM_LEVEL } : GEM_WORDS);

/**
 * A slot as PoB writes it when something stands in it, else as it was given: only the engine knows the empty ones, and
 * it refuses a slot there is not.
 */
const slotOf = ({ facts }: At, asked: string): string =>
  facts.items.find(({ slot }) => folded(slot) === folded(asked))?.slot ?? asked.trim();

const itemChange = async (asked: AskedBy<'item'>, at: At): Promise<Resolved> => {
  const { carry = [] } = asked;
  const slot = slotOf(at, asked.slot);
  if ('id' in asked) {
    const found = await at.items.find(asked.id, at);
    return found.ok ? ok({ kind: 'item', slot, text: found.value, carry }) : found;
  }
  const held = await at.items.put(asked.text);
  return held.ok ? ok({ kind: 'item', slot, text: asked.text, carry }) : held;
};

const flaskChange = ({ slot, on }: AskedBy<'flask'>, { facts, before }: At): Resolved => {
  const isSame = (other: string): boolean => folded(other) === folded(slot);
  const known = facts.flasks.find((flask) => isSame(flask.slot));
  const isPlaced = before.some((change) => change.kind === 'item' && isSame(change.slot));
  if (known !== undefined || isPlaced) {
    return ok({ kind: 'flask', slot: known?.slot ?? slot.trim(), on: on ? 'on' : 'off' });
  }
  const slots = facts.flasks.map((flask) => flask.slot);
  return refuse(
    'unknown-slot',
    `No flask, charm or tincture stands in a slot "${slot}" of this build.`,
    slots.length === 0
      ? 'the active item set holds none'
      : `the closest slots that hold one: ${quoted(closest(slot, slots, OFFERED))}`,
  );
};

const notableOf = ({ names }: At, asked: PassiveWord): Result<Entry<number>, Refusal> => {
  const [other] = meant(names.passives, asked);
  if (other === undefined || meant(names.notables, asked).length > 0) {
    return pick(names.notables, asked, { ...PASSIVE_WORDS, thing: 'notable' });
  }
  return refuse(
    'does-not-fit',
    `"${other.name}" is no notable of the main tree but ${entryText(other)}, so no item can be anointed with it.`,
    closestText(names.notables, other.name),
  );
};

const anointChange = (asked: AskedBy<'anoint'>, at: At): Resolved => {
  const slot = slotOf(at, asked.slot ?? ANOINTED);
  const place = { kind: 'anoint', slot, line: asked.line ?? 1 } as const;
  if (asked.notable === null) {
    return ok({ ...place, notable: 'none' });
  }
  const notable = notableOf(at, asked.notable);
  return notable.ok ? ok({ ...place, notable: notable.value.id }) : notable;
};

const runeChange = (asked: AskedBy<'rune'>, at: At): Resolved => {
  if (at.game === 'poe1') {
    return refuse('does-not-fit', 'This build is of poe1, which has no runes.');
  }
  const place = { kind: 'rune', slot: slotOf(at, asked.slot), socket: asked.socket } as const;
  if (asked.rune === null) {
    return ok({ ...place, rune: 'None' });
  }
  const rune = pick(at.names.runes, asked.rune, RUNE_WORDS);
  return rune.ok ? ok({ ...place, rune: rune.value.id }) : rune;
};

type AddedPassive = Extract<OpenChange, { readonly kind: 'passive'; readonly act: 'add' }>;

const pickOf = (asked: AskedBy<'passive'>): Pick<AddedPassive, 'pick'> => {
  if ('choice' in asked) {
    return { pick: { choice: asked.choice } };
  }
  if ('effect' in asked) {
    return { pick: { effect: asked.effect } };
  }
  return 'tattoo' in asked ? { pick: { tattoo: asked.tattoo } } : {};
};

const passiveChange = (asked: AskedBy<'passive'>, { names }: At): Resolved => {
  const kind = 'passive';
  const found = pick(names.passives, 'remove' in asked ? asked.remove : asked.add, PASSIVE_WORDS);
  if (!found.ok) {
    return found;
  }
  const passive = found.value.id;
  if ('remove' in asked) {
    return ok({ kind, act: 'remove', passive });
  }
  const { attribute, weaponSet = 0 } = asked;
  const open = { ...(attribute === undefined ? {} : { attribute }), ...pickOf(asked) };
  return ok({ kind, act: 'add', passive, weaponSet, ...open });
};

const skillOf = ({ facts, idsMoved }: At, asked: string): Result<ActiveSkill, Refusal> => {
  if (idsMoved && asked.trim().startsWith('#')) {
    return refuse(
      'unknown-skill',
      `The skill id ${asked} is of the build before the sets were switched.`,
      'name the skill by its name, or switch the sets in a call of their own and take the ids of the new build',
    );
  }
  const names = facts.skillGroups.flatMap(({ skills }) => skills);
  return resolveSkill(facts, names.find((name) => folded(name) === folded(asked)) ?? asked);
};

type AddedGem = Extract<OpenChange, { readonly kind: 'gem'; readonly act: 'add' }>;

const gemState = ({
  level,
  quality,
  on,
}: Exclude<AskedBy<'gem'>, { readonly remove: string }>): Pick<
  AddedGem,
  'level' | 'quality' | 'on'
> => ({
  ...(level === undefined ? {} : { level }),
  ...(quality === undefined ? {} : { quality }),
  ...(on === undefined ? {} : { on: on ? 'on' : 'off' }),
});

const gemChange = (asked: AskedBy<'gem'>, at: At): Resolved => {
  const skill = skillOf(at, asked.skill);
  if (!skill.ok) {
    return skill;
  }
  const inGroup = { kind: 'gem', group: skill.value.group.position } as const;
  const withGem = (name: string, change: (gem: string) => Resolved): Resolved => {
    const gem = gemOf(at, name);
    return gem.ok ? change(gem.value.id) : gem;
  };
  if ('remove' in asked) {
    return withGem(asked.remove, (gem) => ok({ ...inGroup, act: 'remove', gem }));
  }
  const state = gemState(asked);
  if ('add' in asked) {
    return withGem(asked.add, (gem) => ok({ ...inGroup, act: 'add', gem, ...state }));
  }
  if ('set' in asked) {
    return withGem(asked.set, (gem) => ok({ ...inGroup, act: 'set', gem, ...state }));
  }
  return withGem(asked.replace, (gem) =>
    withGem(asked.with, (next) => ok({ ...inGroup, act: 'replace', gem, with: next, ...state })),
  );
};

const mainSkillChange = ({ skill: asked }: AskedBy<'main-skill'>, at: At): Resolved => {
  const skill = skillOf(at, asked);
  return skill.ok
    ? ok({ kind: 'main-skill', group: skill.value.group.position, skill: skill.value.skill })
    : skill;
};

const configChange = ({ option, value }: AskedBy<'config'>, { options }: At): Resolved => {
  const checked = checkChange(options, option, value);
  return checked.ok ? ok({ kind: 'config', option, value }) : checked;
};

const stageChange = ({ title }: AskedBy<'stage'>, { facts }: At): Resolved => {
  const stage = resolveStage(facts.sets, title);
  return stage.ok ? ok({ kind: 'stage', ...stage.value.ids }) : stage;
};

const setsChange = (asked: AskedBy<'sets'>, { facts }: At): Resolved => {
  const found = resolveSets(facts.sets, asked);
  if (!found.ok) {
    return found;
  }
  const { tree, items, skills, config } = found.value;
  // Only what was named: the others stay as an earlier change of the list left them.
  return ok({
    kind: 'sets',
    ...(asked.tree === undefined ? {} : { tree }),
    ...(asked.items === undefined ? {} : { items }),
    ...(asked.skills === undefined ? {} : { skills }),
    ...(asked.config === undefined ? {} : { config }),
  });
};

const buildKindReaders = (at: At): BuildKindReaders => ({
  game: at.game,
  groups: at.facts.skillGroups,
  other: at.other,
  skillOf: (asked) => skillOf(at, asked),
  gemOf: (asked) => {
    const gem = gemOf(at, asked);
    return gem.ok ? { ok: true, value: gem.value.id } : gem;
  },
});

const resolveOne = async (asked: AskedChange, at: At): Promise<Resolved> => {
  switch (asked.kind) {
    case 'item':
      return itemChange(asked, at);
    case 'empty':
      return ok({ kind: 'empty', slot: slotOf(at, asked.slot) });
    case 'flask':
      return flaskChange(asked, at);
    case 'anoint':
      return anointChange(asked, at);
    case 'rune':
      return runeChange(asked, at);
    case 'passive':
      return passiveChange(asked, at);
    case 'gem':
      return gemChange(asked, at);
    case 'config':
      return configChange(asked, at);
    case 'main-skill':
      return mainSkillChange(asked, at);
    case 'stage':
      return stageChange(asked, at);
    case 'sets':
      return setsChange(asked, at);
    case 'tree':
    case 'weapon-sets':
    case 'skill-choices':
    case 'skill-group':
    case 'custom-mods':
      return resolveBuildKind(asked, buildKindReaders(at));
  }
};

const SWITCHES: readonly Kind[] = ['stage', 'sets'] as const;
/** The kinds whose words mean something else once the sets are other ones. */
const READS_SETS: readonly Kind[] = [
  'flask',
  'anoint',
  'passive',
  'gem',
  'main-skill',
  'weapon-sets',
  'skill-choices',
] as const;

/** The engine's changes of one candidate in their order, or why the first one that cannot be is refused. */
export const resolveChanges = async (
  changes: readonly AskedChange[],
  resolving: Resolving,
): Promise<Result<readonly OpenChange[], Refusal>> => {
  const open: OpenChange[] = [];
  let at: At = { ...resolving, before: [], idsMoved: false };
  // How many changes stand up to the last switch, 0 once the build after it was read.
  let unread = 0;
  for (const [place, asked] of changes.entries()) {
    if (unread > 0 && READS_SETS.includes(asked.kind)) {
      const next = await resolving.switched(open.slice(0, unread));
      if (!next.ok) {
        return next;
      }
      at = { ...at, ...next.value };
      unread = 0;
    }
    const change = await resolveOne(asked, { ...at, before: changes.slice(0, place) });
    if (!change.ok) {
      return change;
    }
    open.push(change.value);
    if (SWITCHES.includes(asked.kind)) {
      at = { ...at, idsMoved: true };
      unread = open.length;
    }
  }
  return { ok: true, value: open };
};
