// The words a caller writes for a change, a candidate and a named list: a type and a zod schema a kind and a list, each an open table. A new kind is a new member, its schema and one entry.
import { z } from 'zod';
import type { CarryPart, PobValue, SlotList } from '../engine/protocol.ts';
import type { Attribute } from '../engine/taken-passive.ts';
import {
  CustomModsAsked,
  SkillChoicesAsked,
  SkillGroupAsked,
  TreeAsked,
  WeaponSetsAsked,
} from './build-words.ts';
import type { AskedBuildKind } from './build-words.ts';
import { gemState, given, MAX_CONFIG_TEXT, skill, word } from './words.ts';
import type { GemStateWords } from './words.ts';

/** The longest item text, in characters. Its bytes are counted where it is stored. */
const MAX_ITEM_TEXT = 16_384;
const MAX_CHANGES = 50;

/** A passive by its name or by PoB's id. */
export type PassiveWord = string | number;

type PassiveAdded = {
  readonly kind: 'passive';
  readonly add: PassiveWord;
  readonly attribute?: Attribute;
  readonly weaponSet?: 1 | 2;
};

/** One change in the caller's words, by its `kind`. Absent = the caller left it open. */
export type AskedChange =
  | ({
      readonly kind: 'item';
      readonly slot: string;
      readonly carry?: readonly CarryPart[];
    } & ({ readonly text: string } | { readonly id: string }))
  | { readonly kind: 'empty'; readonly slot: string }
  | { readonly kind: 'flask'; readonly slot: string; readonly on: boolean }
  /** `notable` null takes the anoint off. */
  | {
      readonly kind: 'anoint';
      readonly notable: PassiveWord | null;
      readonly slot?: string;
      readonly line?: number;
    }
  /** `rune` null empties the socket. */
  | {
      readonly kind: 'rune';
      readonly slot: string;
      readonly socket: number;
      readonly rune: string | null;
    }
  | PassiveAdded
  | (PassiveAdded & { readonly choice: string })
  | (PassiveAdded & { readonly effect: PassiveWord })
  | (PassiveAdded & { readonly tattoo: string })
  | { readonly kind: 'passive'; readonly remove: PassiveWord }
  | ({ readonly kind: 'gem'; readonly skill: string; readonly add: string } & GemStateWords)
  | { readonly kind: 'gem'; readonly skill: string; readonly remove: string }
  | ({
      readonly kind: 'gem';
      readonly skill: string;
      readonly replace: string;
      readonly with: string;
    } & GemStateWords)
  | ({ readonly kind: 'gem'; readonly skill: string; readonly set: string } & GemStateWords)
  | { readonly kind: 'config'; readonly option: string; readonly value: PobValue }
  | { readonly kind: 'main-skill'; readonly skill: string }
  | { readonly kind: 'stage'; readonly title: string }
  | {
      readonly kind: 'sets';
      readonly tree?: string;
      readonly items?: string;
      readonly skills?: string;
      readonly config?: string;
    }
  | AskedBuildKind;

const slot = (): z.ZodString =>
  word().describe(
    'A slot as `show` with part `items` prints it, for example Ring 1 or Jewel 7960. PoE2: Squire Gloves is that slot of the Squire',
  );

const nameOrId = (): z.ZodType<PassiveWord> => z.union([word(), z.int().nonnegative()]);

const ATTRIBUTE = z
  .enum(['str', 'dex', 'int'])
  .describe(
    'PoE2: what the attribute passives on the path give. Without it: what the build picked most',
  );

const WEAPON_SET = z
  .union([z.literal(1), z.literal(2)])
  .describe('PoE2: the weapon set the points count for. Without it: both');

const SOCKET = z.int().min(1).max(10).describe('The number of the socket, 1 is the first');

const anointSlot = (): z.ZodString =>
  slot().describe('The slot of the anointed item. Amulet without it');
const ANOINT_LINE = z
  .int()
  .min(1)
  .max(4)
  .describe('Which anoint of an item that holds several, from 1. 1 without it');

// Read off the table itself, so a new entry is named without another line.
const notOneOf = (what: string, issue: z.core.$ZodRawIssue): string => {
  const options = issue['options'];
  return options instanceof Array
    ? `${what} is missing or wrong, it is one of ${options.map(String).join(', ')}`
    : `${what} stands in an object`;
};

const ItemAsked = z
  .strictObject({
    kind: z.literal('item'),
    slot: slot(),
    text: z
      .string()
      .min(1)
      .max(MAX_ITEM_TEXT)
      .exactOptional()
      .describe('The item as the game or Path of Building copies it. Either this or `id`'),
    id: word()
      .exactOptional()
      .describe(
        'The id of an item as `show` with part `items` prints it, or the handle of a listing',
      ),
    carry: z
      .array(z.enum(['anoint', 'runes', 'implicits']))
      .min(1)
      .max(3)
      .exactOptional()
      .describe(
        'What the worn item hands on. Without it the new item is measured as its text reads, and the answer names what is left behind',
      ),
  })
  .transform(({ text, id, ...rest }, ctx) => {
    if (text !== undefined && id === undefined) {
      return { ...rest, text };
    }
    if (id !== undefined && text === undefined) {
      return { ...rest, id };
    }
    ctx.addIssue('a change of the kind item takes one of `text` and `id`');
    return z.NEVER;
  })
  .describe('Puts an item in a slot. Charms, flasks, tinctures, jewels and clusters are items too');

const EmptyAsked = z
  .strictObject({ kind: z.literal('empty'), slot: slot() })
  .describe('Takes the item out of a slot');

const FlaskAsked = z
  .strictObject({
    kind: z.literal('flask'),
    slot: word().describe('The slot of a flask, charm or tincture, for example Flask 1 or Charm 2'),
    on: z.boolean().describe('true = it counts in the numbers, false = it gives nothing'),
  })
  .describe('Switches one flask, charm or tincture on or off');

const AnointAsked = z
  .strictObject({
    kind: z.literal('anoint'),
    notable: nameOrId()
      .nullable()
      .describe('The name or the id of a notable passive, null takes the anoint off'),
    slot: anointSlot().exactOptional(),
    line: ANOINT_LINE.exactOptional(),
  })
  .describe('Anoints a worn item');

const RuneAsked = z
  .strictObject({
    kind: z.literal('rune'),
    slot: slot(),
    socket: SOCKET,
    rune: word().nullable().describe('The name of a rune or a soul core, null empties the socket'),
  })
  .describe('PoE2: puts a rune in a socket of a worn item');

const PassiveAsked = z
  .strictObject({
    kind: z.literal('passive'),
    add: nameOrId()
      .exactOptional()
      .describe('The name or the id of a passive to take, with the shortest path to it'),
    remove: nameOrId()
      .exactOptional()
      .describe('Instead of `add`: a passive to give back, with all that hangs on it'),
    attribute: ATTRIBUTE.exactOptional(),
    weapon_set: WEAPON_SET.exactOptional(),
    choice: word().exactOptional().describe('Which option of a passive that offers several'),
    effect: nameOrId()
      .exactOptional()
      .describe('PoE1: the effect of a mastery, its text or its id. A mastery needs it'),
    tattoo: word().exactOptional().describe('PoE1: the name of a tattoo to put on the passive'),
  })
  .transform(({ choice, effect, tattoo, weapon_set: weaponSet, ...asked }, ctx) => {
    const { kind, add, remove, attribute } = asked;
    const picks = given(choice, effect, tattoo);
    if (add === undefined && remove !== undefined && picks + given(attribute, weaponSet) === 0) {
      return { kind, remove };
    }
    if (add === undefined || remove !== undefined || picks > 1) {
      ctx.addIssue(
        'a change of the kind passive takes `add` with at most one of `choice`, `effect` and `tattoo`, or `remove` alone',
      );
      return z.NEVER;
    }
    const taken = {
      kind,
      add,
      ...(attribute === undefined ? {} : { attribute }),
      ...(weaponSet === undefined ? {} : { weaponSet }),
    };
    if (choice !== undefined) {
      return { ...taken, choice };
    }
    if (effect !== undefined) {
      return { ...taken, effect };
    }
    return tattoo === undefined ? taken : { ...taken, tattoo };
  })
  .describe('Takes a passive with the way to it, or gives one back');

const GemAsked = z
  .strictObject({
    kind: z.literal('gem'),
    skill: skill(),
    add: word().exactOptional().describe('The gem to put into the group of the skill'),
    remove: word().exactOptional().describe('Or the gem of the group to take out'),
    replace: word().exactOptional().describe('Or the gem of the group to take out for `with`'),
    with: word().exactOptional().describe('The gem that comes in the place of `replace`'),
    set: word()
      .exactOptional()
      .describe('Or the gem of the group that gets another `level`, `quality` or `on`'),
    ...gemState(),
  })
  .transform(({ kind, skill: of, add, remove, replace, with: next, set, ...state }, ctx) => {
    const isOneAct = given(add, remove, replace, set) === 1 && given(replace) === given(next);
    const states = given(...Object.values(state));
    if (isOneAct && add !== undefined) {
      return { kind, skill: of, add, ...state };
    }
    if (isOneAct && replace !== undefined && next !== undefined) {
      return { kind, skill: of, replace, with: next, ...state };
    }
    if (isOneAct && set !== undefined && states > 0) {
      return { kind, skill: of, set, ...state };
    }
    if (isOneAct && remove !== undefined && states === 0) {
      return { kind, skill: of, remove };
    }
    ctx.addIssue(
      'a change of the kind gem takes one of `add`, `remove` alone, `replace` with `with`, and `set` with at least one of `level`, `quality` and `on`',
    );
    return z.NEVER;
  })
  .describe('Changes one gem in the group of a skill');

const ConfigAsked = z
  .strictObject({
    kind: z.literal('config'),
    option: word().describe(
      'The name of a config option as `show` with part `config` prints it first',
    ),
    value: z
      .union([z.boolean(), z.number(), z.string().max(MAX_CONFIG_TEXT)])
      .describe('true or false, a number, a text, or the value of one choice of a list'),
  })
  .describe('Sets one config option');

/** A state of the config alone: a set of items is measured in it. */
export const ConfigChangesSchema: z.ZodType<
  readonly Extract<AskedChange, { readonly kind: 'config' }>[]
> = z.array(ConfigAsked).min(1).max(MAX_CHANGES);

const MainSkillAsked = z
  .strictObject({ kind: z.literal('main-skill'), skill: skill() })
  .describe('Makes another active skill the main one, whose damage is measured');

const StageAsked = z
  .strictObject({
    kind: z.literal('stage'),
    title: word().describe('The title of a stage as `load` and `show` with part `stages` print it'),
  })
  .describe('Switches tree, items, skills and config together to one stage of a guide');

const SetsAsked = z
  .strictObject({
    kind: z.literal('sets'),
    tree: word().exactOptional().describe('The title of a tree, or its id like #2'),
    items: word().exactOptional().describe('The title of an item set, or its id'),
    skills: word().exactOptional().describe('The title of a skill set, or its id'),
    config: word().exactOptional().describe('The title of a config set, or its id'),
  })
  .refine(({ tree, items, skills, config }) => given(tree, items, skills, config) > 0, {
    error: 'a change of the kind sets takes at least one of `tree`, `items`, `skills`, `config`',
  })
  .describe(
    'Switches single sets where the author named them unlike. What is not named stays. `show` with part `stages` prints the titles and the ids',
  );

export const ChangeSchema: z.ZodType<AskedChange> = z.discriminatedUnion(
  'kind',
  [
    ItemAsked,
    EmptyAsked,
    FlaskAsked,
    AnointAsked,
    RuneAsked,
    PassiveAsked,
    GemAsked,
    ConfigAsked,
    MainSkillAsked,
    StageAsked,
    SetsAsked,
    TreeAsked,
    WeaponSetsAsked,
    SkillChoicesAsked,
    SkillGroupAsked,
    CustomModsAsked,
  ],
  { error: (issue) => notOneOf('the `kind` of a change', issue) },
);

/** The changes of one state, made in their order, all or none. */
export const ChangesSchema: z.ZodType<readonly AskedChange[]> = z
  .array(ChangeSchema)
  .min(1, 'the list is empty: it takes one change or more, `stats` reads the build as it is')
  .max(MAX_CHANGES);

/** The same where no change at all asks for the state as it is. */
export const AnyChangesSchema: z.ZodType<readonly AskedChange[]> = z
  .array(ChangeSchema)
  .max(MAX_CHANGES);

/** One state to measure. Without a name it is called by what it changes. */
export type Candidate = { readonly name?: string; readonly changes: readonly AskedChange[] };

export const CandidateSchema: z.ZodType<Candidate> = z.strictObject({
  name: word().exactOptional(),
  changes: ChangesSchema,
});

/** A list by name with its arguments: its rows come out of PoB's own data. */
export type AskedList =
  | { readonly list: 'anoints'; readonly slot?: string; readonly line?: number }
  | { readonly list: 'supports'; readonly skill: string; readonly replace?: string }
  | {
      readonly list: 'passives';
      readonly within: number;
      readonly small?: boolean;
      readonly weaponSet?: 1 | 2;
      readonly attribute?: Attribute;
    }
  | SlotList;

const AnointsAsked = z
  .strictObject({
    list: z.literal('anoints'),
    slot: anointSlot().exactOptional(),
    line: ANOINT_LINE.exactOptional(),
  })
  .describe('Every notable that can be anointed');

const SupportsAsked = z
  .strictObject({
    list: z.literal('supports'),
    skill: skill(),
    replace: word()
      .exactOptional()
      .describe('The support whose place each one takes. A full group needs it'),
  })
  .describe('Every support gem that fits the skill');

const PassivesAsked = z
  .strictObject({
    list: z.literal('passives'),
    within: z.int().min(1).max(15).describe('At most so many points away'),
    small: z
      .boolean()
      .exactOptional()
      .describe('true = small passives too, not only notables and keystones'),
    weapon_set: WEAPON_SET.exactOptional(),
    attribute: ATTRIBUTE.exactOptional(),
  })
  .transform(({ weapon_set: weaponSet, ...rest }) =>
    weaponSet === undefined ? rest : { ...rest, weaponSet },
  )
  .describe('Every passive near the tree, with its path');

const RunesAsked = z
  .strictObject({ list: z.literal('runes'), slot: slot(), socket: SOCKET })
  .describe('PoE2: every rune and soul core that fits the worn item');

const ItemsAsked = z
  .strictObject({ list: z.literal('items'), slot: slot() })
  .describe('Every item the build holds, worn or not, that fits the slot');

const UniquesAsked = z
  .strictObject({ list: z.literal('uniques'), slot: slot() })
  .describe("Every unique of PoB's own database that fits the slot, at its middle rolls");

export const NamedListSchema: z.ZodType<AskedList> = z.discriminatedUnion(
  'list',
  [AnointsAsked, SupportsAsked, PassivesAsked, RunesAsked, ItemsAsked, UniquesAsked],
  { error: (issue) => notOneOf('the name of a `list`', issue) },
);
