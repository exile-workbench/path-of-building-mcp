// GGG's JSON made into the object PoB's own import reads (S43 R1, R4, R5): which game it is of, what it must hold, and an empty list where PoB would stop at a missing one.
import { itemHash, parseJsonText, parseWith } from '@exile-workbench/contracts';
import type {
  AgentCharacterAnswer,
  AgentCharacterPoe2Answer,
  Game,
  JsonObject,
  Result,
} from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { MAX_BUILD_BYTES } from '../builds/read-build.ts';
import { refuse } from '../commands/command.ts';
import { firstOf } from '../commands/words.ts';
import { Poe1CharacterSchema, Poe2CharacterSchema } from './character-json.ts';
import type { Item, Poe1Character, Poe2Character, Thing } from './character-json.ts';
import { GAME_NAMES } from './door-words.ts';
import type { Refused } from './door-words.ts';

type OfGame =
  | { readonly game: 'poe1'; readonly character: Poe1Character }
  | { readonly game: 'poe2'; readonly character: Poe2Character };

/** What the engine request `import` takes, and what its reader has to know. */
export type Prepared = OfGame & {
  /** As GGG spells it. It is not in `character`: the engine gets none. */
  readonly name: string;
  /** The SHA-1 of the name, as PoB writes it into a build. */
  readonly nameHash: string;
  /** What the JSON did not hold and was taken as empty, one line each. */
  readonly missing: readonly string[];
};

const badImport = (reason: string): Refused =>
  refuse(
    'bad-import',
    `This JSON cannot be imported: ${reason}. No build is held.`,
    "a whole character as GGG's API gives it, with `equipment`, `passives` and in Path of Exile 2 `skills`",
  );

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** GGG writes null for what is not there, and PoB's JSON reader drops such a member. */
const withoutNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(withoutNulls);
  }
  return isObject(value)
    ? Object.fromEntries(
        Object.entries(value)
          .filter(([, member]) => member !== null)
          .map(([key, member]) => [key, withoutNulls(member)]),
      )
    : value;
};

const isAbsent = (value: unknown): boolean => value === undefined || value === null;

/** PoB's realm codes: `realmList` in `vendor/pob1/src/Classes/ImportTab.lua` and pob2. */
const gameOfRealm = (realm: unknown): Game | null => {
  switch (realm) {
    case 'poe2':
      return 'poe2';
    case 'pc':
    case 'xbox':
    case 'sony':
      return 'poe1';
    default:
      return null;
  }
};

/** R1: a game is never guessed. `own` is what the character says of itself, `asked` what the call names. */
const agreedGame = (own: Game | null, asked: Game | null): Result<Game, Refusal> => {
  if (own !== null && asked !== null && own !== asked) {
    return refuse(
      'bad-arguments',
      `The character is of ${GAME_NAMES[own]}, the call names ${GAME_NAMES[asked]}. Nothing was loaded.`,
      `\`game\`: \`${own}\``,
    );
  }
  const game = own ?? asked;
  return game === null
    ? refuse(
        'bad-arguments',
        'The JSON does not say which game it is of: it has no realm this module knows. Nothing was loaded.',
        '`game`: `poe1` or `poe2`',
      )
    : { ok: true, value: game };
};

/** A list PoB stops at when it is not there, and what the build lacks without it. */
type Needed = { readonly key: string; readonly empty: 'list' | 'map'; readonly lost: string };

const JEWELS = {
  key: 'jewels',
  empty: 'list',
  lost: 'no jewel of the tree is in the build',
} as const;

/** `vendor/pob2/src/Classes/ImportTab.lua:927-980`, pob1 `:1131-1200`. */
const NEEDED = {
  poe1: [
    { key: 'hashes', empty: 'list', lost: 'no passive is in the build' },
    { key: 'hashes_ex', empty: 'list', lost: 'no passive of a cluster jewel is in the build' },
    { key: 'mastery_effects', empty: 'map', lost: 'no mastery is in the build' },
    { key: 'skill_overrides', empty: 'map', lost: 'no tattoo is in the build' },
    { key: 'jewel_data', empty: 'map', lost: 'what a jewel does to the tree can be missing' },
  ],
  poe2: [
    { key: 'hashes', empty: 'list', lost: 'no passive is in the build' },
    { key: 'specialisations', empty: 'map', lost: 'no passive of one weapon set is in the build' },
    { key: 'skill_overrides', empty: 'map', lost: 'which attribute a passive gives is not known' },
    { key: 'quest_stats', empty: 'list', lost: 'how many boss faces he broke is not known' },
    { key: 'jewel_data', empty: 'map', lost: 'what a jewel does to the tree can be missing' },
  ],
} as const satisfies Readonly<Record<Game, readonly Needed[]>>;

type Filled = { readonly value: JsonObject; readonly missing: readonly string[] };

const fill = (value: JsonObject, needed: readonly Needed[]): Filled => {
  const absent = needed.filter(({ key }) => isAbsent(value[key]));
  const empty = absent.map(({ key, empty: kind }) => [key, kind === 'list' ? [] : {}] as const);
  return {
    value: { ...value, ...Object.fromEntries(empty) },
    missing: absent.map(({ key, lost }) => `the JSON has no \`${key}\`: ${lost}`),
  };
};

// An abyss jewel is read as an item, all else in a socket of PoE1 as a gem.
const isGem = ({ abyssJewel }: Thing): boolean => abyssJewel !== true;

const gemsIn = (items: readonly Item[]): readonly Thing[] =>
  items.flatMap(({ socketedItems = [] }) => socketedItems).filter(isGem);

// PoB walks the properties of a gem unguarded (pob1 `:1854`, pob2 `:1245`).
const withProperties = <T extends Thing>(gem: T): T =>
  isAbsent(gem.properties) ? { ...gem, properties: [] } : gem;

const withGems = (item: Item): Item => {
  const { socketedItems: held } = item;
  return held === undefined
    ? item
    : { ...item, socketedItems: held.map((each) => (isGem(each) ? withProperties(each) : each)) };
};

const NAMES_SHOWN = 10;

const bareRows = (gems: readonly Thing[]): readonly string[] => {
  const names = gems
    .filter(({ properties }) => isAbsent(properties))
    .map(({ typeLine }) => typeLine ?? 'a gem with no name');
  return names.length === 0
    ? []
    : [
        `the JSON has no \`properties\` of these gems, so PoB counts them at level 20 and quality 0: ${firstOf(names, NAMES_SHOWN)}`,
      ];
};

// The name goes into the title of PoB's window alone, so the engine gets none.
const NO_NAME = 'character';

type Read = Result<OfGame & { readonly bare: readonly string[] }, Refusal>;

type Issues = readonly { readonly path: readonly PropertyKey[]; readonly message: string }[];

// The place and what stands there wrongly, never the value: it can name the character.
const misread = (issues: Issues): Refused => {
  const places = issues.map(({ path, message }) => `${path.map(String).join('.')}: ${message}`);
  return badImport(`it does not read as a character. ${firstOf(places, 3, '. ')}`);
};

const readPoe1 = (value: JsonObject): Read => {
  const read = parseWith(Poe1CharacterSchema, 'a PoE1 character', value);
  if (!read.ok) {
    return misread(read.error.issues);
  }
  const { equipment, guardian, ...rest } = read.value;
  const character: Poe1Character = {
    ...rest,
    name: NO_NAME,
    equipment: equipment.map(withGems),
    guardian: guardian?.map(withGems),
  };
  const bare = bareRows(gemsIn([...equipment, ...(guardian ?? [])]));
  return { ok: true, value: { game: 'poe1', character, bare } };
};

const readPoe2 = (value: JsonObject): Read => {
  const read = parseWith(Poe2CharacterSchema, 'a PoE2 character', value);
  if (!read.ok) {
    return misread(read.error.issues);
  }
  const { skills, ...rest } = read.value;
  const character: Poe2Character = {
    ...rest,
    name: NO_NAME,
    skills: skills.map(withGems).map(withProperties),
  };
  return {
    ok: true,
    value: { game: 'poe2', character, bare: bareRows([...skills, ...gemsIn(skills)]) },
  };
};

const prepared = (came: JsonObject, asked: Game | null): Result<Prepared, Refusal> => {
  const value = withoutNulls(came);
  if (!isObject(value)) {
    return badImport('it is no JSON object');
  }
  const agreed = agreedGame(gameOfRealm(value['realm']), asked);
  if (!agreed.ok) {
    return agreed;
  }
  const game = agreed.value;
  const { name, league, passives } = value;
  // AC3: without these the build would be a bare one that looks whole. An empty list is a character with nothing on.
  const absent = ['equipment', 'passives', ...(game === 'poe2' ? ['skills'] : [])].filter((key) =>
    isAbsent(value[key]),
  );
  if (absent.length > 0) {
    return badImport(
      `it has no ${absent.join(' and no ')}. A character that has none there has an empty list`,
    );
  }
  if (typeof name !== 'string' || name === '') {
    return badImport('it has no name, by which PoB knows the same character again');
  }
  const tree = isObject(passives) ? fill(passives, NEEDED[game]) : null;
  const whole = fill(value, [JEWELS]);
  const filled = {
    ...whole.value,
    league: isAbsent(league) ? '' : league,
    passives: tree === null ? passives : tree.value,
  };
  const read = game === 'poe1' ? readPoe1(filled) : readPoe2(filled);
  if (!read.ok) {
    return read;
  }
  const { bare, ...rest } = read.value;
  return {
    ok: true,
    value: {
      ...rest,
      name,
      // The repo's one SHA-1 of a text.
      nameHash: itemHash(name),
      missing: [...whole.missing, ...(tree?.missing ?? []), ...bare],
    },
  };
};

/** PoE1's site gives two halves, joined here as PoB joins them (`vendor/pob1/src/Classes/ImportTab.lua:838-884`). */
const siteCharacter = ({ character, items, passives }: AgentCharacterAnswer): JsonObject => ({
  ...character,
  equipment: items['items'],
  guardian: items['guardian'],
  passives,
  jewels: passives['items'],
});

const fromAnswer = (
  answer: AgentCharacterAnswer | AgentCharacterPoe2Answer,
  asked: Game | null,
): Result<Prepared, Refusal> => {
  const own = agreedGame('game' in answer ? answer.game : 'poe1', asked);
  if (!own.ok) {
    return own;
  }
  if (!('game' in answer)) {
    return prepared(siteCharacter(answer), own.value);
  }
  const { character } = answer.body;
  return isObject(character)
    ? prepared(character, own.value)
    : badImport('the answer of GGG holds no character');
};

const BYTE_ORDER_MARK = '\u{FEFF}';

const fromText = (json: string, asked: Game | null): Result<Prepared, Refusal> => {
  if (Buffer.byteLength(json) > MAX_BUILD_BYTES) {
    return badImport('it is over 10 MB');
  }
  const read = parseJsonText(json.startsWith(BYTE_ORDER_MARK) ? json.slice(1) : json);
  if (!read.ok) {
    // The parser's own words quote the text.
    return badImport('it is no JSON, or only a part of one');
  }
  if (!isObject(read.value)) {
    return badImport('it is no JSON object');
  }
  // GGG's API wraps the character.
  const { character } = read.value;
  return prepared(isObject(character) ? character : read.value, asked);
};

/** `given` is the door's answer or a JSON text of the caller. `game` is what the call names, if it does. */
export const prepareCharacter = (
  given: AgentCharacterAnswer | AgentCharacterPoe2Answer | string,
  game: Game | null = null,
): Result<Prepared, Refusal> =>
  typeof given === 'string' ? fromText(given, game) : fromAnswer(given, game);
