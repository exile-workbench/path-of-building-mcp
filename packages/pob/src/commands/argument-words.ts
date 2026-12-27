// Why arguments do not fit, in the words of the schema that refused them: what is missing or wrong at which path, and what stands there.
import { z } from 'zod';
import { after } from './words.ts';

type Shape = Readonly<Record<string, unknown>>;

const isShape = (value: unknown): value is Shape =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The members of a union in a JSON schema, or the schema alone. */
const branchesOf = (shape: Shape): readonly Shape[] => {
  const members = shape['oneOf'] ?? shape['anyOf'];
  return Array.isArray(members) ? members.filter(isShape).flatMap(branchesOf) : [shape];
};

const requiredOf = ({ required }: Shape): readonly unknown[] =>
  Array.isArray(required) ? required : [];

const propertiesOf = ({ properties }: Shape): Shape => (isShape(properties) ? properties : {});

/** False for a member whose `kind` or `list` is not the one the caller wrote. One that may be left out tells no member. */
const isMeant = (branch: Shape, given: unknown): boolean =>
  Object.entries(propertiesOf(branch)).every(
    ([name, property]) =>
      !isShape(property) ||
      property['const'] === undefined ||
      !requiredOf(branch).includes(name) ||
      (isShape(given) && given[name] === property['const']),
  );

/** Other words a caller may write for an argument or for its value. The help lists none of them. */
export type OtherWords = {
  /** The other name, then the argument it stands for. */
  readonly names?: Readonly<Record<string, string>>;
  /** By the argument: the other value, then the one it stands for. */
  readonly values?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

const wordIn = <Word>(words: Readonly<Record<string, Word>>, word: unknown): Word | undefined =>
  typeof word === 'string' && Object.hasOwn(words, word) ? words[word] : undefined;

/** The arguments in the words of the schema. One given by both of its names stays as it is, to be refused. */
export const inOwnWords = (raw: unknown, { names = {}, values = {} }: OtherWords): unknown =>
  isShape(raw)
    ? Object.fromEntries(
        Object.entries(raw).map(([name, value]) => {
          const own = wordIn(names, name);
          const said = own === undefined || Object.hasOwn(raw, own) ? name : own;
          return [said, wordIn(wordIn(values, said) ?? {}, value) ?? value];
        }),
      )
    : raw;

type At = { readonly shape: Shape | undefined; readonly given: unknown };

const stepInto = ({ shape, given }: At, key: PropertyKey): At => {
  const inner = branchesOf(shape ?? {})
    .filter((branch) => isMeant(branch, given))
    .map((branch) =>
      typeof key === 'number' ? branch['items'] : propertiesOf(branch)[String(key)],
    )
    .find(isShape);
  if (typeof key === 'number') {
    return {
      shape: inner,
      given: Array.isArray(given) ? z.unknown().parse(given[key]) : undefined,
    };
  }
  return { shape: inner, given: isShape(given) ? given[String(key)] : undefined };
};

/** Goes on in a sentence. A name like PoB keeps its letters. */
const goingOn = (text: string): string =>
  text.replace(/^[A-Z](?=[a-z]* )/u, (first) => first.toLowerCase());

const TYPE_WORDS = [
  ['string', 'a text'],
  ['number', 'a number'],
  ['int', 'a whole number'],
  ['boolean', 'true or false'],
  ['array', 'a list'],
  ['object', 'an object'],
] as const;

const MOST_SHOWN = 40;
const shownOf = (given: unknown): string => {
  const text = JSON.stringify(given);
  return text.length > MOST_SHOWN ? `${text.slice(0, MOST_SHOWN)}...` : text;
};

const takenBy = (issue: z.core.$ZodIssue): string => {
  if (issue.code === 'invalid_type') {
    return `, it takes ${TYPE_WORDS.find(([type]) => type === issue.expected)?.[1] ?? issue.expected}`;
  }
  if (issue.code === 'invalid_value') {
    const values = issue.values.map((value) => JSON.stringify(value));
    return `, it takes ${values.length > 1 ? 'one of ' : ''}${values.join(', ')}`;
  }
  return ', which does not fit';
};

/** The names an object takes, when one inside the arguments has a wrong one. The caller of the outer ones is told by the hint. */
const namesTaken = ({ shape, given }: At): string => {
  const meant = branchesOf(shape ?? {}).filter((branch) => isMeant(branch, given));
  const names = new Set(meant.flatMap((branch) => Object.keys(propertiesOf(branch))));
  return after(', it takes ', [...names].join(', '));
};

// The library's own words for a wrong or missing value. A schema that has words of its own says more.
const ITS_OWN = /^Invalid (?:input|option)\b/u;

/** One issue of a refused call. `schema` is the JSON schema of the arguments `raw` had to fit. */
export const issueWords = (schema: Shape, raw: unknown, issue: z.core.$ZodIssue): string => {
  const { path, message } = issue;
  const name = path.map(String).join('.');
  const at = path.reduce(stepInto, { shape: schema, given: raw });
  if (!ITS_OWN.test(message)) {
    const taken = issue.code === 'unrecognized_keys' ? namesTaken(at) : '';
    return name === '' ? message : `${name}: ${message}${taken}`;
  }
  const { shape, given } = at;
  const description = shape?.['description'];
  const about = after(': ', typeof description === 'string' ? goingOn(description) : '');
  const what = name === '' ? 'What was given' : `\`${name}\``;
  return given === undefined
    ? `${what} is missing${about}`
    : `${what} is ${shownOf(given)}${takenBy(issue)}${about}`;
};
