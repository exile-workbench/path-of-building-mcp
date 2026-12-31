// The groups of lines of a caller's own query: each filter gets the site's id, a group that cannot mean what was asked is refused, and what is asked stands in words.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { firstOf } from '../commands/words.ts';
import type { SiteLines } from './deps.ts';
import { createLineFinder, refused, wordsOfId } from './own-lines.ts';

/** How many lines of a group the text names, the data has them all. */
const NAMED = 12;
/** The longest line of the site has 375 letters. */
const LONGEST = 500;

type Filter = {
  readonly [member: string]: unknown;
  readonly id?: string | undefined;
  readonly line?: string | undefined;
  readonly disabled?: boolean | undefined;
};

export type Group = {
  readonly [member: string]: unknown;
  readonly type: string;
  readonly disabled?: boolean | undefined;
  readonly filters?: readonly Filter[] | undefined;
};

export const GroupSchema: z.ZodType<Group> = z.looseObject({
  type: z.string(),
  disabled: z.boolean().optional(),
  filters: z
    .array(
      z.looseObject({
        id: z.string().optional(),
        line: z.string().max(LONGEST).optional(),
        disabled: z.boolean().optional(),
      }),
    )
    .optional(),
});

/** One group as it is searched, in words. */
export type AskedGroup = { readonly how: string; readonly lines: readonly string[] };

const HOW = {
  and: 'all of',
  not: 'none of',
  if: 'where the item has the line',
  count: 'a count of',
  weight: 'weighted sum of',
  weight2: 'weighted sum of',
} as const satisfies Readonly<Record<string, string>>;

const howOf = (type: string): string =>
  new Map<string, string>(Object.entries(HOW)).get(type) ?? type;

const isOn = ({ disabled }: Pick<Filter, 'disabled'>): boolean => disabled !== true;
const filtersOn = ({ filters = [] }: Group): readonly Filter[] => filters.filter(isOn);

const MembersSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

/** `{"min": 16}` as "min 16". */
const valueWords = (value: unknown): readonly string[] => {
  const members = MembersSchema.safeParse(value);
  return members.success
    ? Object.entries(members.data).map(([name, each]) => `${name} ${String(each)}`)
    : [];
};

/** What the groups that count ask for. */
export const askedOf = (groups: readonly Group[], lines: SiteLines): readonly AskedGroup[] =>
  groups.filter(isOn).flatMap((group) => {
    const on = filtersOn(group);
    const value = valueWords(group['value']).join(', ');
    const how = howOf(group.type);
    return on.length === 0
      ? []
      : [
          {
            how: value === '' ? how : `${how} (${value})`,
            lines: on.map(({ id = '', ...filter }) =>
              wordsOfId(id, valueWords(filter['value']), lines),
            ),
          },
        ];
  });

/** The asked groups as one sentence without its end, empty for a query without lines. */
export const askedWords = (asked: readonly AskedGroup[]): string =>
  asked.map(({ how, lines }) => `${how}: ${firstOf(lines, NAMED, ', ')}`).join('; ');

const LeastSchema = z.looseObject({ min: z.coerce.number() });

const groupRefusal = (group: Group, name: string): ReturnType<typeof refused> | null => {
  const count = filtersOn(group).length;
  if (count === 0) {
    return refused(
      'bad-arguments',
      `${name} holds no filter`,
      'the trade site ignores such a group and answers for the rest of the query: put its lines into `filters` or leave the group out',
    );
  }
  const least = LeastSchema.safeParse(group['value']);
  return group.type === 'count' && least.success && least.data.min > count
    ? refused(
        'bad-arguments',
        `${name} asks for at least ${String(least.data.min)} of its lines and holds ${String(count)}, so no item can have them`,
        `\`value.min\` of the group: at most ${String(count)}`,
      )
    : null;
};

/** Each filter with an id of the site in the place of its words. */
const filtersReady = (
  { filters = [] }: Group,
  { name, find }: { readonly name: string; readonly find: ReturnType<typeof createLineFinder> },
): Result<readonly Filter[], Refusal> => {
  const ready: Filter[] = [];
  for (const filter of filters) {
    const { line, type, ...rest } = filter;
    if ((line === undefined) === (filter.id === undefined)) {
      return refused(
        'bad-arguments',
        `A filter of ${name} needs exactly one of \`id\` and \`line\`: ${JSON.stringify(filter).slice(0, LONGEST)}`,
        '`line`: the words of the line, for example {"line": "# to maximum Life", "value": {"min": 10}}; `id`: the trade site\'s own id of it',
      );
    }
    if (line === undefined) {
      ready.push(filter);
      continue;
    }
    const id = find({
      line,
      type: typeof type === 'string' ? type : undefined,
      value: rest['value'],
    });
    if (!id.ok) {
      return id;
    }
    ready.push({ ...rest, id: id.value });
  }
  return { ok: true, value: ready };
};

type Reading = {
  readonly lines: SiteLines;
  /** A link of the site holds an empty group `and` of the page's own. */
  readonly from: 'query' | 'link';
};

export const groupsReady = (
  groups: readonly Group[],
  { lines, from }: Reading,
): Result<readonly Group[], Refusal> => {
  const find = createLineFinder(lines);
  const ready: Group[] = [];
  for (const [i, group] of groups.entries()) {
    const name = `Group ${String(i + 1)} of \`stats\`, of the type ${group.type},`;
    const isOfPage = from === 'link' && group.type === 'and' && filtersOn(group).length === 0;
    const refusal = isOn(group) && !isOfPage ? groupRefusal(group, name) : null;
    if (refusal !== null) {
      return refusal;
    }
    const filters = filtersReady(group, { name, find });
    if (!filters.ok) {
      return filters;
    }
    ready.push(group.filters === undefined ? group : { ...group, filters: [...filters.value] });
  }
  return { ok: true, value: ready };
};
