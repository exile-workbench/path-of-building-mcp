// The test-file time budget (S7 R19): a vitest reporter that names a file over the budget of its `@layer` header and fails one with no header, and the one run-all trigger list (ADR-0008) vitest and the gate both read.
// eslint-disable-next-line no-restricted-imports -- the reporter reads each test file's header comment for its @layer line, outside any test
import { readFileSync } from 'node:fs';
import type { Reporter, TestModule } from 'vitest/node';
import { CALIBRATION_ENV, fileCeilings, gateText, type BudgetCeilings } from './calibration.ts';
import { longestWait } from './slot-wait.ts';

/**
 * Repo-relative files whose change makes every test and leg run (ADR-0008, TS-TEST-20): vitest
 * forceRerunTriggers and the gate. `packages/config/**` holds the lint, tsconfig, depcruise, knip and
 * prettier configs, which packages extend by relative path with no workspace dependency; two parts of it
 * do not count, as nothing outside reads them: the fitness tests, and knip.json, read by the knip leg and one of those. A patch of `apt` or `ee2` selects its readers
 * (scripts/landing/select.mjs, ADR-0008), any other path under patches/ runs everything.
 * Forms: `*` one name, `**` the rest of the path, `!(a|b)` a name but these.
 */
export const RUN_ALL_TRIGGERS: readonly string[] = Object.freeze([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'eslint.config.js',
  'vitest.config.ts',
  '.prettierignore',
  '.gitattributes',
  'packages/config/!(knip.json)',
  'packages/config/!(fitness)/**/*',
  // vitest reads a trigger under any folder: the .ts files are apps/overlay/test/patches.
  'patches/!(*.ts)',
  'patches/!(apt|ee2)/**/*',
  'patches/@(apt|ee2)/!(*.patch)',
  'patches/@(apt|ee2)/*/**/*',
  '.gitmodules',
  // A vitest globalSetup: vitest selects no test by one.
  'apps/overlay/test/hold-refused-ports.ts',
]);

const SEGMENTS: Readonly<Record<string, string>> = Object.freeze({
  // Any folders or none, its slash with it.
  '**/': '(?:[^/]+/)*',
});

const patternOf = (trigger: string): RegExp => {
  const segments = trigger.split(/(?<=\/)/u).map(
    (s) =>
      SEGMENTS[s] ??
      s
        .replaceAll('.', String.raw`\.`)
        .replaceAll('*', '[^/]*')
        .replace(/^@/u, '')
        .replace(/^!(\(.+\))/u, '(?!$1(?:/|$))[^/]+'),
  );
  return new RegExp(`^${segments.join('')}$`, 'iu');
};

/** The trigger a repo-relative path matches, in any case and with either slash, or undefined. */
export const runAllTrigger = (
  file: string,
  triggers: readonly string[] = RUN_ALL_TRIGGERS,
): string | undefined => {
  const path = file.replaceAll('\\', '/');
  return triggers.find((t) => patternOf(t).test(path));
};

type Layer = 'unit' | 'module' | 'e2e' | 'budget';

const LAYER = /^\/\/ @layer (unit|module|e2e|budget)\b/u;

const toLayer = (name: string | undefined): Layer | undefined => {
  switch (name) {
    case 'unit':
    case 'module':
    case 'e2e':
    case 'budget': {
      return name;
    }
    case undefined: {
      return undefined;
    }
    default: {
      return undefined;
    }
  }
};

/** The layer a `// @layer <unit|module|e2e|budget>` line of the file's leading comment names, or undefined. */
export const readLayer = (source: string): Layer | undefined => {
  const lines = source.split('\n');
  const end = lines.findIndex((line) => !line.startsWith('//'));
  const header = end === -1 ? lines : lines.slice(0, end);
  return toLayer(header.map((line) => LAYER.exec(line)?.[1]).find((name) => name !== undefined));
};

const ceilingOf = (layer: Layer, ceilings: BudgetCeilings): number | undefined => {
  switch (layer) {
    case 'unit': {
      return ceilings.unitMs;
    }
    case 'module': {
      return ceilings.moduleMs;
    }
    case 'e2e':
    case 'budget': {
      return undefined;
    }
  }
};

export type FileRun = {
  readonly file: string;
  readonly source: string;
  readonly durationMs: number;
};

/** One line per file over its budget or without a header. An empty list = every file inside its budget. */
export const judgeFiles = (runs: readonly FileRun[], ceilings: BudgetCeilings): string[] =>
  runs.flatMap(({ file, source, durationMs }) => {
    const layer = readLayer(source);
    if (layer === undefined) {
      return [
        `budget: FAIL ${file} has no "// @layer unit|module|e2e|budget" line in its header comment. Fix: add the header its AC tag names.`,
      ];
    }
    const ceiling = ceilingOf(layer, ceilings);
    const ms = Math.round(durationMs);
    return ceiling !== undefined && ms > ceiling
      ? [`budget: FAIL ${file} ${String(ms)} ms over the ${layer} budget of ${String(ceiling)} ms`]
      : [];
  });

export type BudgetReporterOptions = {
  readonly ceilings?: BudgetCeilings;
  /** The calibration text the gate passes in EW_CALIBRATION_MS. Ignored when `ceilings` is given. */
  readonly calibration?: string;
  readonly readSource?: (absolutePath: string) => string;
  readonly print?: (line: string) => void;
};

const readUtf8 = (path: string): string => readFileSync(path, 'utf8');
const printLine = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const MAX_CAUSES = 3;
const MAX_CAUSE_CHARS = 200;

// What vitest reports of a thrown value: one that is no Error (`throw { code: 5 }`, `throw null`) has no message.
type Thrown = { readonly name?: unknown; readonly message?: unknown } | null | undefined;

const messageOf = (thrown: Thrown): string =>
  typeof thrown?.message === 'string' ? thrown.message : 'a thrown value with no message';

const causeKind = (thrown: Thrown) => {
  const message = messageOf(thrown);
  if (/^(?:(?:Test|Hook) timed|Timed) out in /u.test(message)) {
    return 'timeout';
  }
  return thrown?.name === 'AssertionError' ? 'assertion' : 'error';
};

/** Why a red file is red: `<timeout|assertion|error>: <test or suite>: <the error's first line>`, its first few. */
const causesOf = (m: TestModule): string[] =>
  [
    { at: '(file)', errors: m.errors() },
    ...[...m.children.allSuites()].map((s) => ({ at: s.fullName, errors: s.errors() })),
    ...[...m.children.allTests('failed')].map((t) => ({
      at: t.fullName,
      errors: t.result().errors ?? [],
    })),
  ]
    .flatMap(({ at, errors }) =>
      errors.map((e) => {
        const line = `${causeKind(e)}: ${at}: ${messageOf(e).split('\n')[0] ?? ''}`;
        return line.slice(0, MAX_CAUSE_CHARS);
      }),
    )
    .slice(0, MAX_CAUSES);

/** The tests of a file, each with the notes its hooks left. */
const notesOf = (m: TestModule): { readonly name: string; readonly meta: object }[] =>
  [...m.children.allTests()].map((t) => ({
    name: `${m.relativeModuleId} > ${t.fullName}`,
    meta: t.meta(),
  }));

type Diagnostic = ReturnType<TestModule['diagnostic']>;

// A file's own time: importing it (top-level work and suite callbacks), its setup files, its tests and hooks.
const fileMs = (d: Diagnostic): number => d.collectDuration + d.setupDuration + d.duration;

/**
 * Times each file by its import, setup, tests and hooks (vitest's per-module diagnostic), never the
 * run's wall clock. The ceilings scale with the gate's calibration (EW_CALIBRATION_MS); none or an
 * unusable one = the fixed ceilings, the unusable one with its reason. Prints `budget: FAIL ...` per offender, then `budget: <n> files checked, <k> over`.
 * Time over a budget is a warning the gate shows: exit code 1 only for a file with no `@layer` header.
 */
export const createBudgetReporter = (options: BudgetReporterOptions = {}): Reporter => {
  const calibrated = fileCeilings(options.calibration ?? gateText(CALIBRATION_ENV));
  const ceilings = options.ceilings ?? calibrated.ceilings;
  const note = options.ceilings === undefined ? calibrated.note : undefined;
  const readSource = options.readSource ?? readUtf8;
  const print = options.print ?? printLine;
  return {
    onTestRunEnd: (testModules: readonly TestModule[]) => {
      const runs = testModules.map((m) => ({
        file: m.relativeModuleId,
        source: readSource(m.moduleId),
        durationMs: fileMs(m.diagnostic()),
      }));
      for (const m of testModules) {
        if (m.state() === 'failed') {
          print(`test: FAIL ${m.relativeModuleId}`);
          causesOf(m).forEach((cause) => {
            print(`test: WHY ${m.relativeModuleId} ${cause}`);
          });
        }
        const skipped = [...m.children.allTests('skipped')].length;
        if (skipped > 0) {
          print(`test: SKIP ${m.relativeModuleId} ${String(skipped)}`);
        }
      }
      if (note !== undefined) {
        print(note);
      }
      const wait = longestWait(testModules.flatMap(notesOf));
      if (wait !== null) {
        print(wait);
      }
      const failures = judgeFiles(runs, ceilings);
      failures.forEach((line) => {
        print(line);
      });
      print(
        `budget: ${String(runs.length)} files checked, ${String(failures.length)} over or unlabelled`,
      );
      if (runs.some((run) => readLayer(run.source) === undefined)) {
        process.exitCode = 1;
      }
    },
  };
};
