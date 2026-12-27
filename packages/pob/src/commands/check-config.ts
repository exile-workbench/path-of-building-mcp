// The command `check-config`: every assumption of a build, its source, and the main numbers with that one alone turned off, each a request of its own inside one held run.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { bothWeaponsName, figureValue, isMeanOfBoth } from '../answers/value.ts';
import type { AnswerRow } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import { closest } from '../config/closest.ts';
import { offValue } from '../config/off-value.ts';
import { assumptionsOf } from '../config/sources.ts';
import type { Assumption } from '../config/sources.ts';
import type { Change, ConfigOption, Outputs, PobValue, ProbeRow } from '../engine/protocol.ts';
import type { Runs } from '../runs/runs.ts';
import { configOptions, probe } from './ask-engine.ts';
import { nameOf, STATES, toldAs } from './assumption-rows.ts';
import type { CheckedAssumption, Trial } from './assumption-rows.ts';
import { checkConfigText, trialsIn } from './check-config-text.ts';
import type { CheckEnd, CheckHead, Waiting } from './check-config-text.ts';
import { buildIdArgument, command, refuse } from './command.ts';
import type { Call, Command } from './command.ts';
import { heldBuild, readNow } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answerOfRun, waitArgument } from './held-run.ts';
import { movedFigures } from './moved.ts';
import { unsourcedOf } from './unsourced.ts';

const LIMIT = { ms: 180_000, from: 'start' } as const;

type Context = Parameters<Parameters<Runs['start']>[0]['work']>[0];

/** One value to measure an assumption at, or why it cannot be. */
type Attempt = { readonly at: PobValue | null } & (
  { readonly change: Change } | { readonly reason: string }
);

const attemptsOf = (
  { subject, state, value, forecastAt, most }: Assumption,
  options: ReadonlyMap<string, ConfigOption>,
): readonly Attempt[] => {
  const isMissing = state === 'under-credited';
  if (subject.kind === 'flask') {
    const change = { kind: 'flask', slot: subject.slot, on: isMissing ? 'on' : 'off' } as const;
    return [{ at: isMissing ? true : null, change }];
  }
  const { option: name } = subject;
  if (state === 'play' && forecastAt.length > 0) {
    return forecastAt.map((at) => ({ at, change: { kind: 'config', option: name, value: at } }));
  }
  const option = options.get(name);
  if (isMissing && most !== undefined) {
    return [{ at: most, change: { kind: 'config', option: name, value: most } }];
  }
  if (isMissing) {
    return option?.type === 'check'
      ? [{ at: true, change: { kind: 'config', option: name, value: true } }]
      : [{ at: true, reason: 'it takes an amount, and how much the character has is not known' }];
  }
  const off = option === undefined ? null : offValue(option);
  return off === null || off === value
    ? [{ at: null, reason: 'it stands at the default of Path of Building, which has no "off"' }]
    : [{ at: null, change: { kind: 'config', option: name, value: off } }];
};

const trialOf = (
  at: Trial['at'],
  row: ProbeRow | undefined,
  { before, rows }: { readonly before: Outputs; readonly rows: readonly AnswerRow[] },
): Trial => {
  if (row === undefined || !row.ok) {
    return { at, kind: 'not measured', reason: row?.message ?? 'the engine left it out' };
  }
  const figures = rows.map(({ name, label, unit, value }) => ({
    ...{ name, unit, before: { label, value } },
    after: {
      label,
      // A row that is not measured has a reason of its own, which its output does not know.
      value:
        before.has(name) && value.kind === 'not measured' ? value : figureValue(row.outputs, name),
    },
  }));
  const numbers = Object.fromEntries(figures.map(({ name, after }) => [name, after.value]));
  return { at, kind: 'measured', moved: movedFigures(figures), numbers };
};

const notMeasured = (attempts: readonly Attempt[], reason: string): readonly Trial[] =>
  attempts.map((attempt) => ({
    ...{ at: attempt.at, kind: 'not measured' },
    reason: 'reason' in attempt ? attempt.reason : reason,
  }));

/** Measures one assumption. A failure is its own row and stops no other. */
const trialsOf = async (
  attempts: readonly Attempt[],
  { build, measured, headline }: Read,
  call: Call,
): Promise<readonly Trial[]> => {
  const changes = attempts.flatMap((attempt) => ('change' in attempt ? [[attempt.change]] : []));
  if (changes.length === 0) {
    return notMeasured(attempts, '');
  }
  const rows = headline.sections.flatMap((section) => section.rows);
  const names = rows.flatMap(({ name }) =>
    isMeanOfBoth(measured.outputs, name) ? [name, bothWeaponsName(name)] : [name],
  );
  const reply = await probe(build, { probes: changes, names }, call);
  return reply.ok
    ? attempts.map(({ at }, index) =>
        trialOf(at, reply.value.rows[index], { before: measured.outputs, rows }),
      )
    : notMeasured(attempts, reply.error.message);
};

const inOrder = (assumptions: readonly Assumption[]): readonly Assumption[] =>
  STATES.flatMap((state) => assumptions.filter((each) => toldAs(each) === state));

const wanted = (
  assumptions: readonly Assumption[],
  only: readonly string[] | undefined,
): Result<readonly Assumption[], Refusal> => {
  const ordered = inOrder(assumptions);
  if (only === undefined) {
    return { ok: true, value: ordered };
  }
  const names = ordered.map(nameOf);
  const unknown = only.find((name) => !names.includes(name));
  if (unknown === undefined) {
    return { ok: true, value: ordered.filter((each) => only.includes(nameOf(each))) };
  }
  return refuse(
    'unknown-option',
    `"${unknown}" is no assumption of this build, nothing was measured.`,
    names.length === 0
      ? 'this build has no assumption'
      : `the closest ones: ${closest(unknown, names, 3).join(', ')}. Without \`only\` all are answered`,
  );
};

type Asked = { readonly build: PobBuild; readonly only: readonly string[] | undefined };

const waitingOf = (
  { name, assumption }: Omit<Waiting, 'attempts'>,
  attempts: readonly Attempt[],
): Waiting => ({
  ...{ name, assumption },
  attempts: attempts.map((attempt) => ({
    at: attempt.at,
    never: 'reason' in attempt ? attempt.reason : null,
  })),
});

const check = async (
  { build, only }: Asked,
  call: Call,
  { report, open, expectRows }: Pick<Context, 'report' | 'open' | 'expectRows'>,
): Promise<CheckEnd> => {
  const read = await readNow(build, call);
  if (!read.ok) {
    return read;
  }
  const { measured, basis, headline, file } = read.value;
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const byName = new Map(options.value.map((option) => [option.name, option]));
  const all = assumptionsOf(build.game, measured.facts, options.value);
  const asked = wanted(all, only);
  if (!asked.ok) {
    return asked;
  }
  const toMeasure = asked.value.map((assumption) => ({
    ...{ name: nameOf(assumption), assumption },
    attempts: attemptsOf(assumption, byName),
  }));
  const head: CheckHead = {
    ...{ buildId: build.id, read: { basis, headline, file } },
    unsourced: unsourcedOf(all),
    show: only === undefined ? 'first' : 'all',
    asked: toMeasure.map(({ attempts, ...each }) => waitingOf(each, attempts)),
  };
  open(head);
  expectRows(toMeasure.length);
  for (const { attempts, ...each } of toMeasure) {
    const row: CheckedAssumption = { ...each, trials: await trialsOf(attempts, read.value, call) };
    report(row);
  }
  return { ok: true, value: null };
};

export const checkConfigCommand: Command = command({
  name: 'check-config',
  purpose:
    'Tests what the numbers of a held build assume: use it before you trust a damage or a pool, and before anything is bought on them. For every config option, flask and charm that is on it returns the source on the character, or that none was found, and the main numbers with that one alone turned off; then what could be on and what that would change. It measures one after another: after `wait_s` it answers those that are done with a `run_id`, and `run` gives the rest. It cannot judge uptime in play.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    only: z
      .array(z.string().min(1).max(200))
      .min(1)
      .max(200)
      .optional()
      .describe(
        'Measures only these assumptions, by the names this command prints: an option like conditionEnemyShocked or a slot like Flask 1. Absent = all',
      ),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, only, wait_s: waitS } = args;
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    return answerOfRun(
      {
        ...{ command: 'check-config', args, limit: LIMIT },
        work: async (context) =>
          check(
            { build: build.value, only },
            { ...call, signal: context.signal, runId: context.runId },
            context,
          ),
      },
      {
        ...{ waitS, rows: 0, text: checkConfigText },
        ...{ build: build.value, measuredOf: trialsIn },
      },
      call,
    );
  },
});
