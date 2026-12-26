// The stages of a build and its single sets by title (S40 R21a, AC9, AC51): the four ids are resolved here, PoB is only told which ones to take.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { mixesStages } from '../answers/basis.ts';
import { plainText } from '../answers/value.ts';
import type { BuildFacts, BuildSet, Change, SetList } from '../engine/protocol.ts';
import { refuse } from './command.ts';

type Sets = BuildFacts['sets'];
type ListName = keyof Sets;

/** One set of each list. */
export type SetIds = Omit<Extract<Change, { readonly kind: 'stage' }>, 'kind'>;

/** One title that all four lists hold. */
export type Stage = { readonly title: string; readonly ids: SetIds };

const LIST_WORDS = {
  trees: 'trees',
  items: 'item sets',
  skills: 'skill sets',
  config: 'config sets',
} as const satisfies Readonly<Record<ListName, string>>;
const LIST_NAMES = ['trees', 'items', 'skills', 'config'] as const satisfies readonly ListName[];

// PoB's own name of a set with no title (`vendor/pob2/src/Modules/Build.lua:904`).
const UNTITLED = 'Default';
const LINK = /\{([0-9A-Za-z,]+)\}/u;

const orUntitled = (title: string): string => (title === '' ? UNTITLED : title);
const titleOf = ({ title }: BuildSet): string => orUntitled(plainText(title));
const marksOf = (title: string): readonly string[] => LINK.exec(title)?.[1]?.split(',') ?? [];
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The set a stage takes of one list: the only one, the one with its `{link}` mark, or the one with the tree's title. */
const inList = ({ all }: SetList, treeTitle: string, mark: string | null): number | null => {
  const [only] = all;
  if (only !== undefined && all.length === 1) {
    return only.id;
  }
  // As in PoB (`vendor/pob2/src/Modules/Build.lua:637-735`, `:899-954`): of two sets with one mark the last counts, with one title the first.
  const found =
    mark === null
      ? all.find((set) => titleOf(set) === treeTitle)
      : all.findLast((set) => marksOf(titleOf(set)).includes(mark));
  return found?.id ?? null;
};

/** What one tree asks of the other lists. A null is a list that does not hold it. */
type Candidate = {
  readonly title: string;
  readonly treeTitle: string;
  readonly tree: number;
  readonly items: number | null;
  readonly skills: number | null;
  readonly config: number | null;
};

const candidateOf = (sets: Sets, tree: BuildSet, mark: string | null): Candidate => {
  const treeTitle = titleOf(tree);
  const bare = orUntitled(plainText(treeTitle.replace(LINK, '')));
  return {
    title: mark === null ? treeTitle : `${bare} {${mark}}`,
    treeTitle,
    tree: tree.id,
    items: inList(sets.items, treeTitle, mark),
    skills: inList(sets.skills, treeTitle, mark),
    config: inList(sets.config, treeTitle, mark),
  };
};

// PoB's own search puts `[version]` before the title of a tree of an older game version (`GetSpecList`) and then finds no
// stage of that name: here the titles are compared as the author wrote them.
const candidatesOf = (sets: Sets): readonly Candidate[] =>
  sets.trees.all.flatMap((tree) => {
    const marks = marksOf(titleOf(tree));
    return marks.length === 0
      ? [candidateOf(sets, tree, null)]
      : marks.map((mark) => candidateOf(sets, tree, mark));
  });

const stageOf = ({ title, tree, items, skills, config }: Candidate): readonly Stage[] =>
  items === null || skills === null || config === null
    ? []
    : [{ title, ids: { tree, items, skills, config } }];

const holdsMany = (sets: Sets): boolean => LIST_NAMES.some((name) => sets[name].all.length > 1);

/** The stages in the order of the trees, none when every list holds one set. Of two trees with one title the first counts. */
export const stagesOf = (sets: Sets): readonly Stage[] => {
  const all = holdsMany(sets) ? candidatesOf(sets).flatMap(stageOf) : [];
  return all.filter(({ title }, at) => all.findIndex((each) => each.title === title) === at);
};

const activeIds = ({ trees, items, skills, config }: Sets): SetIds => ({
  tree: trees.active,
  items: items.active,
  skills: skills.active,
  config: config.active,
});

/** Whether the build stands on these four sets. */
export const standsOn = (sets: Sets, ids: SetIds): boolean => {
  const now = activeIds(sets);
  return (
    now.tree === ids.tree &&
    now.items === ids.items &&
    now.skills === ids.skills &&
    now.config === ids.config
  );
};

const quoted = (titles: readonly string[]): string =>
  titles.map((title) => `"${title}"`).join(', ');

const MIXED =
  'WARNING: the active tree, items, skills and config are no stage of this build, so the numbers mix stages';

const setText = (set: BuildSet): string => `#${String(set.id)} "${titleOf(set)}"`;

const ARGUMENTS = {
  trees: 'tree',
  items: 'items',
  skills: 'skills',
  config: 'config',
} as const satisfies Readonly<Record<ListName, keyof SetIds>>;

/** Sets of one list with one title: the title alone does not say which one the build stands on, or which one a stage takes. */
const twinRows = (sets: Sets, stages: readonly Stage[]): readonly string[] =>
  LIST_NAMES.flatMap((name) => {
    const { all, active } = sets[name];
    const titles = [...new Set(all.map(titleOf))];
    return titles.flatMap((title) => {
      const ids = all.filter((set) => titleOf(set) === title).map(({ id }) => id);
      if (ids.length < 2) {
        return [];
      }
      const stage = stages.find((each) => each.title === title);
      const hash = ids.map((id) => `#${String(id)}`).join(', ');
      const now = ids.includes(active) ? `, the active one is #${String(active)}` : '';
      const taken =
        stage === undefined
          ? ''
          : `The stage "${title}" takes #${String(stage.ids[ARGUMENTS[name]])}, `;
      return [
        `WARNING: ${String(ids.length)} of the ${LIST_WORDS[name]} are titled "${title}": ${hash}${now}. ${taken}\`change\` with kind \`sets\` and \`${ARGUMENTS[name]}\` "#${String(ids.at(-1))}" picks one by its id`,
      ];
    });
  });

const activeRow = (sets: Sets): string => {
  const on = LIST_NAMES.map((name) => {
    const { all, active } = sets[name];
    const set = all.find(({ id }) => id === active);
    const text = set === undefined ? `#${String(active)}` : setText(set);
    return `${ARGUMENTS[name]} ${text}`;
  });
  return `Active: none of the stages, the build stands on ${on.join(', ')}`;
};

/** What is said of the stages beside the numbers. Nothing when every list holds one set (AC9). */
export const stageRows = (sets: Sets): readonly string[] => {
  if (!holdsMany(sets)) {
    return [];
  }
  const stages = stagesOf(sets);
  const active = stages.find(({ ids }) => standsOn(sets, ids));
  const titles = stages.map(({ title }) => title);
  const isMixed = mixesStages(sets);
  const standing = active === undefined ? activeRow(sets) : `Active stage: "${active.title}"`;
  return [
    ...(isMixed ? [MIXED] : []),
    ...twinRows(sets, stages),
    ...(isMixed && active === undefined ? [] : [standing]),
    stages.length === 0
      ? 'Stages: no title stands in all four lists, so none can be switched as a whole. `change` with kind `sets` picks single sets, `show` with part `stages` lists them'
      : `Stages \`change\` can switch to with kind \`stage\`: ${quoted(titles)}`,
  ];
};

// A caller may have the title from PoB's window, which shows `[0_4] Title` for an older tree.
const withoutVersion = (title: string): string => title.replace(/^\[\d[^\]]*\] /u, '');

const matches = (title: string, asked: string): boolean =>
  same(title, asked) || same(title, withoutVersion(asked));

const listsWithout = (sets: Sets, { items, skills, config }: Candidate): readonly ListName[] => [
  ...(items === null ? (['items'] as const) : []),
  ...(skills === null ? (['skills'] as const) : []),
  ...(config === null ? (['config'] as const) : []),
];

const listed = (sets: Sets, name: ListName): string =>
  `the ${LIST_WORDS[name]} (${quoted(sets[name].all.map(titleOf))})`;

/** The four ids of a stage by its title, or a refusal that names the lists that do not hold it (AC51). */
export const resolveStage = (sets: Sets, title: string): Result<Stage, Refusal> => {
  const asked = plainText(title);
  const hits = candidatesOf(sets).filter(
    (each) => matches(each.title, asked) || matches(each.treeTitle, asked),
  );
  const [stage] = hits.flatMap(stageOf);
  if (stage !== undefined) {
    return { ok: true, value: stage };
  }
  const [near] = hits;
  const missing = near === undefined ? (['trees'] as const) : listsWithout(sets, near);
  const titles = stagesOf(sets).map((each) => each.title);
  return refuse(
    'unknown-stage',
    `"${asked}" is no stage of this build, nothing was changed. It does not stand in ${missing.map((name) => listed(sets, name)).join(' and in ')}.`,
    titles.length === 0
      ? 'no title stands in all four lists of this build: the change kind `sets` picks single sets by title'
      : `the stages: ${quoted(titles)}. The change kind \`sets\` picks single sets by title`,
  );
};

/** Titles of single sets, by the names of the arguments. An absent one stays as it is. */
export type SetPicks = {
  readonly tree?: string | undefined;
  readonly items?: string | undefined;
  readonly skills?: string | undefined;
  readonly config?: string | undefined;
};

const idOf = (text: string): number | null => {
  const digits = /^#(\d+)$/u.exec(text)?.[1];
  return digits === undefined ? null : Number(digits);
};

const pickOf = (sets: Sets, name: ListName, title: string | undefined): Result<number, Refusal> => {
  const { active, all } = sets[name];
  if (title === undefined) {
    return { ok: true, value: active };
  }
  const [asked, id] = [plainText(title), idOf(title)];
  const found = all.filter((set) => (id === null ? matches(titleOf(set), asked) : set.id === id));
  const [first] = found;
  if (first !== undefined && found.length === 1) {
    return { ok: true, value: first.id };
  }
  const words = LIST_WORDS[name];
  return first === undefined
    ? refuse(
        'unknown-stage',
        `None of the ${words} of this build is "${asked}", nothing was changed.`,
        `the ${words}: ${all.map(setText).join(', ')}`,
      )
    : refuse(
        'unknown-stage',
        `${String(found.length)} of the ${words} of this build are "${asked}", nothing was changed.`,
        `name one by its id: ${found.map(setText).join(', ')}`,
      );
};

/** The four ids after single picks, or the title that stands in its list not at all or twice. */
export const resolveSets = (sets: Sets, picks: SetPicks): Result<SetIds, Refusal> => {
  const tree = pickOf(sets, 'trees', picks.tree);
  const items = pickOf(sets, 'items', picks.items);
  const skills = pickOf(sets, 'skills', picks.skills);
  const config = pickOf(sets, 'config', picks.config);
  if (!tree.ok) {
    return tree;
  }
  if (!items.ok) {
    return items;
  }
  if (!skills.ok) {
    return skills;
  }
  if (!config.ok) {
    return config;
  }
  return {
    ok: true,
    value: {
      tree: tree.value,
      items: items.value,
      skills: skills.value,
      config: config.value,
    },
  };
};

/** The part `stages` of `show`: the stages, then each list with its ids. */
export const stageListRows = (sets: Sets): readonly string[] => [
  ...(holdsMany(sets) ? stageRows(sets) : ['The build has no stages: each list holds one set']),
  ...LIST_NAMES.flatMap((name) => [
    '',
    `The ${LIST_WORDS[name]}:`,
    ...sets[name].all.map(
      (set) => `- ${setText(set)}${set.id === sets[name].active ? ', active' : ''}`,
    ),
  ]),
];
