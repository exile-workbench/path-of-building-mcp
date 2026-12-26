// What a vitest run of named files needs (ADR-0008): vitest resolves one Vite config after another, each with this
// repo's whole config read again, so a run of one light file waited for ten projects. Exports namedFiles, projectsHolding, oncePerRun.
import { matchesGlob } from 'node:path';
import type { TestProjectInlineConfiguration } from 'vitest/config';

/** vitest's flags whose next word is their value, not a file. The word after any other bare flag may be either: every project is loaded. */
const TAKES_VALUE = [
  '-t',
  '--testNamePattern',
  '--project',
  '--reporter',
  '--outputFile',
  '--maxWorkers',
  '--testTimeout',
  '--hookTimeout',
  '--configLoader',
] as const;
/** With one of these the named paths mean other files, or another config. */
const MOVES_ROOT = /^(?:-r|-c|--root|--dir|--config)(?:=|$)/u;
/** A glob would read it as a pattern. */
const PLAIN = /^[\w./@-]+\.test\.ts$/u;

/**
 * The test files a `vitest run` names, by their path in the repo; `undefined` when it names none, or anything that is not exactly one
 * file: every project is loaded then, as vitest takes such a word for a part of any path.
 */
export const namedFiles = (
  argv: readonly string[],
  fileAt: (word: string) => string | undefined,
): readonly string[] | undefined => {
  const [command, ...words] = argv;
  if (command !== 'run' || words.some((word) => MOVES_ROOT.test(word))) {
    return undefined;
  }
  const isValue = (at: number): boolean => TAKES_VALUE.some((flag) => flag === words[at - 1]);
  const isDoubtful = (at: number): boolean => /^-[^=]*$/u.test(words[at - 1] ?? '') && !isValue(at);
  const names = words.filter((word, at) => !word.startsWith('-') && !isValue(at));
  if (words.some((word, at) => !word.startsWith('-') && isDoubtful(at))) {
    return undefined;
  }
  const files = names.flatMap((word) => fileAt(word.replace(/:\d+$/u, '')) ?? []);
  const known = files.filter((file) => PLAIN.test(file));
  return known.length === 0 || known.length < names.length ? undefined : [...new Set(known)];
};

/** The projects that run one of `files`, each with its own of them alone. All of `projects` with no file named, or when one of them is in none. */
export const projectsHolding = (
  projects: readonly TestProjectInlineConfiguration[],
  files: readonly string[] | undefined,
  globsOf: (files: readonly string[]) => string[],
): TestProjectInlineConfiguration[] => {
  if (files === undefined) {
    return [...projects];
  }
  const held = projects.map((project) => {
    const { include = [], exclude = [] } = project.test ?? {};
    const isIn = (file: string, globs: readonly string[]): boolean =>
      globs.some((glob) => matchesGlob(file, glob));
    return { project, own: files.filter((file) => isIn(file, include) && !isIn(file, exclude)) };
  });
  const found = new Set(held.flatMap(({ own }) => own));
  return files.every((file) => found.has(file))
    ? held.flatMap(({ project, own }) =>
        own.length === 0 ? [] : [{ ...project, test: { ...project.test, include: globsOf(own) } }],
      )
    : [...projects];
};

const KEPT = 'exile-workbench.vitest-lists';

/**
 * `make`'s list, asked once a process: vitest evaluates the whole config again for each project with a plugin of its own, and the list
 * is read from every test file.
 */
export const oncePerRun = (
  argv: readonly string[],
  make: () => readonly string[],
  keeper: object = globalThis,
): readonly string[] => {
  const kept: unknown = Reflect.get(keeper, Symbol.for(KEPT));
  // A watch reads a changed config anew.
  if (argv[0] === 'run' && Array.isArray(kept)) {
    return kept.map(String);
  }
  const made = make();
  Reflect.set(keeper, Symbol.for(KEPT), made);
  return made;
};
