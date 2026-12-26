// The command `defence` (S43 R44 to R50, R52a): the defence report of a held build, then what it is without each temporary source. The work is a held run, so the report as it stands is answered while the sources are still measured.
import { z } from 'zod';
import { withAssumptions } from '../answers/basis.ts';
import { DAMAGE_TYPES } from '../answers/counted.ts';
import { valueOf } from '../answers/value.ts';
import type { AnswerRow, AnswerValue } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import type { Hit } from '../defence/max-hits.ts';
import { defenceOf } from '../defence/report.ts';
import type { Defence } from '../defence/report.ts';
import { needsGemIds, temporarySources } from '../defence/sources.ts';
import type { DefenceSource } from '../defence/sources.ts';
import type { Outputs, PobValue } from '../engine/protocol.ts';
import type { Candidate } from '../measure/measure.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import type { Runs } from '../runs/runs.ts';
import { configOptions, names } from './ask-engine.ts';
import { buildIdArgument, command } from './command.ts';
import type { Call, Command } from './command.ts';
import { defenceRunText, sourceIn } from './defence-text.ts';
import type { DefenceEnd, Entry, Stands } from './defence-text.ts';
import { heldBuild, readNow } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answerOfRun, waitArgument } from './held-run.ts';
import { headlineFigures, movedFigures } from './moved.ts';
import type { MovedFigure } from './moved.ts';

const LIMIT = { ms: 900_000, from: 'first-row' } as const; // S43 "Timers", S41 R25
const ALL_OFF = 'every temporary source off at once';

type Context = Parameters<Parameters<Runs['start']>[0]['work']>[0];
const PINNED: Readonly<Record<'infinite' | 'minus infinite', PobValue>> = {
  infinite: Infinity,
  'minus infinite': -Infinity,
} as const;

/** The outputs of a row: those of the base, with every one that moved (S41 R13). */
const outputsOf = (base: Outputs, { moved }: MeasuredRow): Outputs => {
  const after = new Map(base);
  for (const { name, to } of moved) {
    switch (to.kind) {
      case 'computed':
        after.set(name, to.value);
        break;
      case 'infinite':
      case 'minus infinite':
        after.set(name, PINNED[to.kind]);
        break;
      case 'not computed here':
      case 'not measured':
        after.delete(name);
        break;
    }
  }
  return after;
};

const bindingValue = ({ maxHits: { binding, notComputed } }: Defence): AnswerValue =>
  binding?.value ?? valueOf(notComputed.length === 0 ? Infinity : undefined);

/** Every figure the report prints, the binding max hit first. */
const figureRows = (defence: Defence, outputs: Outputs): readonly AnswerRow[] => [
  {
    ...{ name: 'Binding', label: 'Binding max hit', unit: '', notes: [] },
    value: bindingValue(defence),
  },
  ...DAMAGE_TYPES.map(({ name, word }): AnswerRow => ({
    ...{ name: `${name}MaximumHitTaken`, label: `Max hit, ${word}`, unit: '', notes: [] },
    value: valueOf(outputs.get(`${name}MaximumHitTaken`)),
  })),
  ...defence.sections.flatMap(({ rows }) => rows),
];

type State = { readonly defence: Defence; readonly outputs: Outputs };

const movedBetween = (before: State, after: State): readonly MovedFigure[] => {
  const side = ({ defence, outputs }: State): Parameters<typeof headlineFigures>[0] => ({
    headline: {
      warnings: [],
      sections: [{ title: 'Defence', rows: figureRows(defence, outputs), atZero: [] }],
    },
    ...{ outputs, skill: '' },
  });
  return movedFigures(
    headlineFigures(side(before), side(after), (outputs, name) => valueOf(outputs.get(name))),
  );
};

const entryOf = (row: Row, now: State, read: Read & { readonly hit: Hit | undefined }): Entry => {
  const isAll = row.name === ALL_OFF;
  if (row.reason !== null) {
    const { message: reason } = row.reason;
    return isAll ? { kind: 'all-off', reason } : { kind: 'alone', name: row.name, reason };
  }
  const { build, measured, hit } = read;
  const outputs = outputsOf(measured.outputs, row);
  const without = defenceOf(build.game, outputs, {
    facts: measured.facts,
    ...(hit === undefined ? {} : { hit }),
  });
  if (!isAll) {
    const moved = movedBetween(now, { defence: without, outputs });
    return { kind: 'alone', name: row.name, moved };
  }
  // A cap and an immunity stand among the figures of the report, the rest does not.
  const breaks = row.losses.filter(
    ({ breaks: isBreak, kind }) => isBreak && kind !== 'cap' && kind !== 'immunity',
  );
  return { kind: 'all-off', without, breaks: breaks.map(({ what }) => what) };
};

/** PoB's ids of its gems by name, none when it did not answer: a source then says that it was not switched. */
const gemIdsOf = async (
  { build, measured: { facts } }: Read,
  call: Call,
): Promise<ReadonlyMap<string, readonly string[]>> => {
  if (!needsGemIds(build.game, facts)) {
    return new Map();
  }
  const named = await names(build, facts.identity.treeVersion, call);
  const byName = Map.groupBy(named.ok ? named.value.gems : [], ({ name }) => name);
  return new Map([...byName].map(([name, same]) => [name, same.map(({ id }) => id)]));
};

const candidatesOf = (sources: readonly DefenceSource[]): readonly Candidate[] => {
  const alone = sources.flatMap((source) =>
    'off' in source ? [{ name: source.name, changes: [source.off], marks: [], source }] : [],
  );
  const all = alone.filter(({ source }) => source.temporary).flatMap(({ changes }) => changes);
  return [
    ...(all.length === 0 ? [] : [{ name: ALL_OFF, changes: all, marks: [] }]),
    ...alone.map(({ name, changes, marks }) => ({ name, changes, marks })),
  ];
};

type Asked = { readonly build: PobBuild; readonly hit: Hit | undefined };

/** A refusal after the report as it stands is about the sources alone. */
const lookedAt = async (
  { build, hit }: Asked,
  call: Call,
  { runId, report, step, expectRows }: Context,
): Promise<DefenceEnd> => {
  const read = await readNow(build, call);
  if (!read.ok) {
    return read;
  }
  const { measured, basis, file } = read.value;
  const { game } = build;
  const { outputs, facts } = measured;
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const { sources, unsourced } = temporarySources({
    ...{ game, facts, options: options.value },
    gemIds: await gemIdsOf(read.value, call),
  });
  const defence = defenceOf(game, outputs, { facts, ...(hit === undefined ? {} : { hit }) });
  const candidates = candidatesOf(sources);
  expectRows(1 + candidates.length);
  const stands: Stands = {
    ...{ kind: 'stands', buildId: build.id, file, defence, sources },
    basis: withAssumptions(basis, unsourced),
  };
  report(stands);
  step('the report as it stands');
  if (candidates.length === 0) {
    return { ok: true, value: { recordNotes: [] } };
  }
  // A run that is ended here throws: the run keeps that as its result, and the report as it stands is there.
  const done = await call.measure({
    ...{ build, candidates, options: options.value, signal: call.signal, runId },
    onRow: (row) => {
      report(entryOf(row, { defence, outputs }, { ...read.value, hit }));
    },
  });
  if (!done.ok) {
    return done;
  }
  call.signal.throwIfAborted();
  step('the sources, each alone');
  return { ok: true, value: { recordNotes: done.value.recordNotes } };
};

export const defenceCommand: Command = command({
  name: 'defence',
  purpose:
    'Reports where the defence of a held build gives way: use it for "why do I die" and before a defensive purchase. It returns the smallest hit that kills from full pools and the next ones, then pools, layers, resistances and ailments, each also without the flasks, charms, charges and guard skills that hold it up, and what each of them is worth. Counts with no source on the character are named. After `wait_s` it answers what is ready with a `run_id` for `run`. It does not say which content a build is for, and no max hit counts evasion or block.',
  args: z
    .strictObject({
      build_id: buildIdArgument(),
      hit_type: z
        .enum(DAMAGE_TYPES.map(({ word }) => word))
        .optional()
        .describe(
          'The damage type of a hit to set beside the max hit of that type, for example the one that killed the character. It goes with `hit_amount`',
        ),
      hit_amount: z
        .number()
        .positive()
        .max(1e9)
        .optional()
        .describe('The size of that hit before mitigation'),
      wait_s: waitArgument(),
    })
    .refine((args) => (args.hit_type === undefined) === (args.hit_amount === undefined), {
      error: '`hit_type` and `hit_amount` go together',
    }),
  run: async (args, call) => {
    const { build_id: id, hit_type: type, hit_amount: amount, wait_s: waitS } = args;
    const held = await heldBuild(id, call);
    if (!held.ok) {
      return held;
    }
    const build = held.value;
    const hit = type === undefined || amount === undefined ? undefined : { type, amount };
    return answerOfRun(
      {
        ...{ command: 'defence', args, limit: LIMIT },
        work: async (context) =>
          lookedAt(
            { build, hit },
            { ...call, signal: context.signal, runId: context.runId },
            context,
          ),
      },
      { waitS, rows: 0, text: defenceRunText, build, measuredOf: sourceIn },
      call,
    );
  },
});
