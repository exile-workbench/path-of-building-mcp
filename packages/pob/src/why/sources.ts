// The lines of a number put together by the thing they come from (S44 R13, R14, D-S44-5): one source is one thing a person can take off.
import { plainText, valueOf, valueText } from '../answers/value.ts';
import { ordinal } from '../builds/build-id.ts';
import type { ReadGroup, ReadLine, ReadSource, ReadValues } from '../engine/explain-request.ts';
import type { BuildFacts, SkillGroup } from '../engine/protocol.ts';
import type { FoundSource, SourceLine, SourceWithLines } from './explanation.ts';
import { madeBy } from './item-line.ts';
import { KINDS } from './proof.ts';
import { takenOff } from './taken-off.ts';
import type { SourceFacts } from './taken-off.ts';

type SourcesAbout = SourceFacts & {
  /** The groups that change an output of the formula and stand in no step of it, as `Formula.feeds` names them (R14). */
  readonly feeding?: readonly { readonly group: string; readonly output: string }[];
};

type Of<Kind extends ReadSource['kind']> = Extract<ReadSource, { readonly kind: Kind }>;
type Named = Pick<FoundSource, 'kind' | 'name' | 'where'>;

/** The thing itself, whatever effect or line of it a modifier names. */
const keyOf = (source: ReadSource): string => {
  switch (source.kind) {
    case 'item':
      return JSON.stringify([source.kind, source.name, source.slots]);
    case 'gem':
      return JSON.stringify([source.kind, source.placed ?? source.effect]);
    case 'passive':
    case 'option':
    case 'typed':
    case 'quest':
    case 'character':
    case 'effect':
    case 'unnamed':
      return JSON.stringify(source);
  }
};

/** The name of PoB's own window: a magic item keeps the words around its base there. */
const itemNamed = ({ name, slots }: Of<'item'>): Named => ({
  kind: 'item',
  name: plainText(name),
  where: slots.length === 0 ? 'in no slot' : slots.join(', '),
});

const passiveNamed = ({ id, name, allocated, givenBy }: Of<'passive'>): Named => {
  const gives = givenBy?.anoint === null ? 'given by the item in' : 'anoint of';
  const where = allocated || givenBy === null ? 'passive' : `${gives} ${givenBy.slot}, passive`;
  return { kind: 'passive', name: plainText(name), where: `${where} ${String(id)}` };
};

const skillOf = ({ skills, mainActiveSkill, gems }: SkillGroup): string =>
  skills[mainActiveSkill - 1] ?? gems[0]?.name ?? 'no skill';

/** The place of a group moves with a change (T5.3), so it is told only where two groups have one name. */
const groupWords = (group: SkillGroup, { skillGroups }: BuildFacts): string => {
  const name = skillOf(group);
  const isShared = skillGroups.filter((each) => skillOf(each) === name).length > 1;
  return [`gem group of ${name}`, ...(isShared ? [`group ${String(group.position)}`] : [])].join(
    ', ',
  );
};

const gemNamed = ({ name, placed }: Of<'gem'>, facts: BuildFacts): Named => {
  const group = facts.skillGroups.find(({ position }) => position === placed?.group);
  const gem = group?.gems[(placed?.place ?? 0) - 1];
  return {
    kind: 'gem',
    name: plainText(gem?.name ?? name),
    where: group === undefined ? 'no gem of this build' : groupWords(group, facts),
  };
};

const optionNamed = ({ option: name }: Of<'option'>, { facts, options }: SourceFacts): Named => {
  if (name === null) {
    return { kind: 'option', name: 'A modifier of the config', where: 'no option holds it' };
  }
  const label = plainText(options.find((each) => each.name === name)?.label ?? '');
  const held = facts.config.input.get(name) ?? facts.config.placeholder.get(name);
  const value =
    held === undefined || typeof held === 'boolean' ? '' : ` = ${valueText(valueOf(held))}`;
  return {
    kind: 'option',
    name: `${label === '' ? name : label.replace(/:$/u, '')}${value}`,
    where: `config option ${name}`,
  };
};

const typedNamed = ({ title }: Of<'typed'>): Named => ({
  kind: 'typed',
  name: title === '' ? 'Typed modifiers' : `Typed modifiers "${plainText(title)}"`,
  where: 'typed into the config by hand',
});

const characterNamed = ({ of }: Of<'character'>): Named =>
  of === 'Base'
    ? { kind: 'character', name: "The character's own base", where: 'its level and class' }
    : { kind: 'character', name: plainText(of), where: 'an attribute of the character' };

const named = (source: ReadSource, about: SourceFacts): Named => {
  switch (source.kind) {
    case 'item':
      return itemNamed(source);
    case 'passive':
      return passiveNamed(source);
    case 'gem':
      return gemNamed(source, about.facts);
    case 'option':
      return optionNamed(source, about);
    case 'typed':
      return typedNamed(source);
    case 'quest':
      return { kind: 'quest', name: plainText(source.place), where: 'a quest' };
    case 'character':
      return characterNamed(source);
    case 'effect':
      return { kind: 'effect', name: plainText(source.name), where: 'a buff or an ailment' };
    case 'unnamed':
      return {
        ...{ kind: 'unnamed', name: 'A modifier with no source' },
        where: 'Path of Building names none',
      };
  }
};

/** The name with its place. */
export const sourceText = ({ name, where }: Pick<Named, 'name' | 'where'>): string =>
  `${name} (${where})`;

/** What gives a modifier, by a name a person knows. */
export const nameOfSource = (source: ReadSource, about: SourceFacts): string =>
  sourceText(named(source, about));

const lineValue = (value: number | boolean): SourceLine['value'] => {
  const word = value === Infinity ? 'infinite' : 'minus infinite';
  return typeof value === 'boolean' || Number.isFinite(value) ? value : word;
};

type Placed = {
  readonly read: ReadLine;
  readonly line: SourceLine;
  /** The place of its group among the asked ones. */
  readonly at: number;
};

const placedLines = (groups: readonly ReadGroup[], { facts }: SourceFacts): readonly Placed[] =>
  groups.flatMap((group, at) =>
    group.failed === null
      ? group.lines.map((read) => ({
          ...{ read, at },
          line: {
            ...{ group: group.id, kind: KINDS[group.type], value: lineValue(read.value) },
            ...{ text: madeBy(read, facts), modifier: read.modifier },
            ...{ condition: read.condition, follows: read.follows },
          },
        }))
      : [],
  );

const sizeOf = ({ read: { value } }: Placed): number => Math.abs(Number(value));

// PoB walks its tables in an order that differs per process, so none of it may show in the answer (T7.2).
const byPlace = (a: Placed, b: Placed): number => {
  if (a.at !== b.at) {
    return a.at - b.at;
  }
  return sizeOf(a) === sizeOf(b)
    ? ordinal(JSON.stringify(a.line), JSON.stringify(b.line))
    : sizeOf(b) - sizeOf(a);
};

const feedsOf = (
  lines: readonly Placed[],
  feeding: NonNullable<SourcesAbout['feeding']>,
): FoundSource['feeds'] =>
  [...new Set(feeding.map(({ output }) => output))].flatMap((output) => {
    const groups = feeding.filter((each) => each.output === output).map(({ group }) => group);
    const own = lines.filter(({ line }) => groups.includes(line.group));
    const amount = own.reduce((sum, { read }) => sum + Number(read.value), 0);
    return own.length === 0 ? [] : [{ output, amount }];
  });

const sourceOf = (
  source: ReadSource,
  lines: readonly Placed[],
  about: SourcesAbout,
): SourceWithLines => {
  const sorted = lines.toSorted(byPlace);
  return {
    source: {
      ...named(source, about),
      ...takenOff(source, about),
      lines: sorted.map(({ line }) => line),
      feeds: feedsOf(sorted, about.feeding ?? []),
    },
    read: sorted.map(({ read }) => read),
  };
};

/**
 * One source a thing, each with the lines of the reading it was made of, in a fixed order. A group that failed has no
 * line to give: the proof names it. For an output without a formula the groups of PoB's breakdown are handed in.
 */
export const sourcesOf = (
  { groups }: Pick<ReadValues, 'groups'>,
  about: SourcesAbout,
): readonly SourceWithLines[] => {
  const byThing = Map.groupBy(placedLines(groups, about), ({ read }) => keyOf(read.source));
  const keyed = ({ source: { name, where, change } }: SourceWithLines): string =>
    JSON.stringify([name, where, change]);
  return [...byThing.values()]
    .flatMap((lines) =>
      lines[0] === undefined ? [] : [sourceOf(lines[0].read.source, lines, about)],
    )
    .toSorted((a, b) => ordinal(keyed(a), keyed(b)));
};
