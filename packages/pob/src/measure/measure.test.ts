// @layer unit. S41 R3, R22, R25, AC17, AC18: the one way a candidate is measured, over a pool the test plays.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import { ordinal } from '../builds/build-id.ts';
import type {
  Change,
  ConfigOption,
  EngineAnswer,
  Outputs,
  PobValue,
  Tried,
} from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import { createRuns, RunEnd } from '../runs/runs.ts';
import { createMeasure } from './measure.ts';
import type { Candidate } from './measure.ts';
import { RowSchema } from './row.ts';
import { NO_NOTES } from './measure.testkit.ts';
import type { Row } from './row.ts';

type Deps = Parameters<typeof createMeasure>[0];
type Options = Parameters<Deps['ask']>[2];
type Reply = Awaited<ReturnType<Deps['ask']>>;
type Ask = Parameters<ReturnType<typeof createMeasure>>[0];

const STATE = corpusState('p2-flameblast');
const NOTES = NO_NOTES;

const outputsWith = (moves: Readonly<Record<string, PobValue>>): Outputs =>
  new Map([...STATE.outputs, ...Object.entries(moves)]);

const SHOCK = {
  ...{ name: 'conditionEnemyShocked', label: 'Is the enemy Shocked?', section: 'Combat' },
  ...{ type: 'check', choices: [], defaultValue: null, defaultPlaceholder: null },
} as const satisfies ConfigOption;

type Play = {
  readonly base?: Readonly<Record<string, PobValue>>;
  readonly after?: Readonly<Record<string, PobValue>>;
  readonly notes?: Partial<TryNotes>;
};
const tried = ({ base = {}, after = {}, notes = {} }: Play): Tried => ({
  base: { outputs: outputsWith(base), facts: STATE.facts },
  after: { outputs: outputsWith(after), facts: STATE.facts },
  notes: { ...NOTES, ...notes },
});

/** What the engine answers to a candidate, by the option its one change names. 'control' is the empty list. */
type Script = Readonly<Record<string, (time: number) => Promise<Reply> | Reply>>;

const value = (play: Play): EngineAnswer => ({ ok: true, value: tried(play) });
const lost = (code: 'engine-died' | 'engine-timeout' | 'off', printed: readonly string[] = []) =>
  ({ ok: false, code, message: `planted ${code}`, printed }) as const;

const nameIn = (changes: readonly Change[]): string => {
  const [first] = changes;
  return first?.kind === 'config' ? first.option : 'control';
};

const candidate = (name: string): Candidate => ({
  name,
  changes: [{ kind: 'config', option: name, value: true }],
  marks: [`mark of ${name}`],
});

const differing = (a: Outputs, b: Outputs): readonly string[] =>
  [...new Set([...a.keys(), ...b.keys()])]
    .filter((name) => !Object.is(a.get(name), b.get(name)))
    .toSorted(ordinal);

type Bench = {
  readonly asked: () => readonly { readonly name: string; readonly runId: string | undefined }[];
  readonly run: (over?: Partial<Ask>) => ReturnType<ReturnType<typeof createMeasure>>;
  readonly told: () => readonly string[];
};

/** Keeps the pool's promise on `accept`: an answer that is not taken is asked once more, of another engine. */
const bench = (script: Script): Bench => {
  const asked: { name: string; runId: string | undefined }[] = [];
  const told: string[] = [];
  const play = async (name: string, { signal, accept }: Options): Promise<Reply> => {
    const gone = Promise.withResolvers<never>();
    signal.addEventListener('abort', () => {
      gone.reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
    for (const time of [1, 2]) {
      const answer = (script[name] ?? (() => value({})))(time);
      const reply = await Promise.race([answer, gone.promise]);
      if (!reply.ok || accept(reply.value)) {
        return reply;
      }
    }
    return { ok: false, code: 'not-accepted', message: 'twice', printed: [] };
  };
  const measure = createMeasure({
    ask: async (_, { changes }, options) => {
      const name = nameIn(changes);
      asked.push({ name, runId: options.runId });
      options.signal.throwIfAborted();
      return play(name, options);
    },
    differing,
    prepare: ({ facts, options }, changes) =>
      nameIn(changes) === 'shocking'
        ? {
            changes: [
              ...changes,
              ...options.map(
                ({ name }) => ({ kind: 'config', option: name, value: false }) as const,
              ),
            ],
            assumed: ['measured with the shock off: its only source goes'],
          }
        : { changes, assumed: facts === STATE.facts ? [] : ['another base'] },
    describe: (_, { base, after, notes }) => ({
      ...{
        losses: [],
        gains: [],
        wearable: null,
        carried: notes.carried,
        leftBehind: notes.leftBehind,
      },
      // As the comparing does it: some lines have no modifier and leave no number wrong.
      notRead: [...notes.notRead, ...notes.noModel]
        .map(({ line }) => line)
        .filter((line) => line !== 'Can be modified while Corrupted'),
      moved: differing(base.outputs, after.outputs).map((name) => ({
        ...{ name, from: { kind: 'infinite' }, to: { kind: 'infinite' } },
      })),
      ...{ zero: null, assumed: notes.assumed },
    }),
  });
  return {
    asked: () => asked,
    told: () => told,
    run: async (over = {}) =>
      measure({
        build: buildOf('poe2'),
        options: [SHOCK],
        candidates: [],
        signal: new AbortController().signal,
        onRow: ({ name }) => {
          told.push(name);
        },
        ...over,
      }),
  };
};

const briefly = (rows: readonly Row[]): readonly (readonly [string, string, string | null])[] =>
  rows.map(({ name, status, reason }) => [name, status, reason?.message ?? null]);

const damage = Number(STATE.outputs.get('CombinedDPS'));
const better = async (): Promise<Reply> =>
  Promise.resolve(value({ after: { CombinedDPS: damage * 1.5 } }));

describe('the control row', () => {
  it('one moved output refuses the whole answer', async () => {
    const t = bench({ control: () => value({ after: { Spirit: 1234.5 } }), good: better });
    const answer = await t.run({ candidates: [candidate('good')] });

    expect(answer).toEqual({
      ok: false,
      error: {
        code: 'control-moved',
        message:
          'The control row changes nothing and still moved Spirit: no number of this call can be trusted, none is shown.',
        hint: 'a defect of this module or of Path of Building on this build, never a property of the candidates',
      },
    });
    expect(t.asked().map(({ name }) => name)).toEqual(['control']);
    expect(t.told()).toEqual([]);
  });

  it('goes first, one request of its own, and stands outside the rows', async () => {
    const t = bench({ good: better });
    const answer = await t.run({ candidates: [candidate('good')], runId: 'r7' });
    const list = answer.ok ? answer.value : null;

    expect(t.asked()).toEqual([
      { name: 'control', runId: 'r7' },
      { name: 'good', runId: 'r7' },
    ]);
    expect(list?.control).toMatchObject({ name: 'control', status: 'measured', score: 0 });
    expect(list?.control.zero?.code).toBe('same-as-now');
    expect(list?.rows).toHaveLength(1);
    expect(list?.rows[0]).toMatchObject({ name: 'good', marks: ['mark of good'] });
    expect(list?.base.outputs).toEqual(STATE.outputs);
    expect(
      [list?.control, ...(list?.rows ?? [])].map((row) => RowSchema.safeParse(row).success),
    ).toEqual([true, true]);
  });

  it.each([
    [
      'PoB died',
      lost('engine-died', ['boom']),
      { code: 'engine-died', hint: 'the last line it printed: boom' },
    ],
    ['over 60 s', lost('engine-timeout'), { code: 'engine-timeout' }],
    [
      'Path of Building did not take it: no tree',
      { ok: false, code: 'refused-by-pob', message: 'no tree', printed: [] } as const,
      { code: 'bad-build' },
    ],
  ])('that is not measured refuses the call: %s', async (why, reply, expected) => {
    const t = bench({ control: () => reply });
    const answer = await t.run({ candidates: [candidate('good')] });

    expect(answer.ok ? null : answer.error).toEqual({
      ...expected,
      message: `Build b0123456789ab itself was not measured, so nothing was: ${why}.`,
    });
  });

  it('stands before a list with nothing in it, and a stat nobody knows is refused after it', async () => {
    const t = bench({});
    expect(await t.run()).toMatchObject({ ok: true, value: { rows: [], guide: [] } });
    const refused = await t.run({ candidates: [candidate('good')], by: 'CombinedDSP' });
    expect(refused).toMatchObject({ ok: false, error: { code: 'bad-arguments' } });
    expect(t.told()).toEqual([]);
  });
});

describe('a candidate that fails', () => {
  it('is named with its reason and the others are measured', async () => {
    const full = {
      code: 'group-full',
      message: 'the group has 5',
      names: ['Arcane Surge'],
    } as const;
    const t = bench({
      first: better,
      killsIt: () => lost('engine-died', ['a line', 'PANIC']),
      hangs: () => lost('engine-timeout'),
      fullGroup: () => ({ ok: true, value: { refused: full } }),
      notHeld: () => ({
        ok: true,
        value: { refused: { code: 'not-applied', message: 'PoB did not take the change' } },
      }),
      refusedByPob: () => ({
        ...{ ok: false, code: 'refused-by-pob', message: 'no such slot', printed: [] },
      }),
      ourBug: () => ({ ok: false, code: 'bug', message: 'nil index', printed: [] }),
      last: better,
    });
    const unknown: Candidate = {
      name: 'a handle',
      refused: { code: 'unknown-handle', message: 'no listing L0' },
    };
    const names = ['first', 'killsIt', 'hangs', 'fullGroup', 'notHeld', 'refusedByPob', 'ourBug'];
    const candidates = [...names.map(candidate), unknown, candidate('last')];
    const answer = await t.run({ candidates });
    const rows = answer.ok ? answer.value.rows : [];

    expect(briefly(rows)).toEqual([
      ['first', 'measured', null],
      ['killsIt', 'not-measured', 'PoB died'],
      ['hangs', 'not-measured', 'over 60 s'],
      ['fullGroup', 'refused', 'the group has 5'],
      ['notHeld', 'not-measured', 'PoB did not take the change'],
      ['refusedByPob', 'refused', 'Path of Building did not take it: no such slot'],
      [
        'ourBug',
        'not-measured',
        'this module failed on it, which says nothing about the candidate: nil index',
      ],
      ['a handle', 'refused', 'no listing L0'],
      ['last', 'measured', null],
    ]);
    expect(rows[1]?.reason?.hint).toBe('the last line it printed: PANIC');
    expect(rows[3]?.reason?.hint).toBe('Arcane Surge');
    expect(rows.every((row) => RowSchema.safeParse(row).success)).toBe(true);
    expect(new Set(t.told())).toEqual(new Set(candidates.map(({ name }) => name)));
  });
});

describe('a base that differs in the middle of a list', () => {
  it('is measured once more, and a second difference names the outputs and gives no number', async () => {
    const off = { base: { Spirit: 1, Mana: 2 }, after: { CombinedDPS: 1 } };
    const t = bench({
      once: (time) => (time === 1 ? value(off) : value({ after: { CombinedDPS: damage * 2 } })),
      twice: () => value(off),
    });
    const names = ['a', 'once', 'twice', 'z'];
    const answer = await t.run({ candidates: names.map(candidate) });
    const rows = answer.ok ? answer.value.rows : [];

    expect(briefly(rows)).toEqual([
      ['a', 'measured', null],
      ['once', 'measured', null],
      [
        'twice',
        'not-measured',
        'two engines read the build itself otherwise than the control row, in Mana, Spirit',
      ],
      ['z', 'measured', null],
    ]);
    expect(rows.map(({ score }) => score)).toEqual([0, 1, null, 0]);
    expect(rows[2]).toMatchObject({ reason: { code: 'base-differs' }, columns: [], moved: [] });
  });
});

describe('a cancel between two rows', () => {
  it.each([
    [new RunEnd('cancelled'), 'cancelled', 'cancelled'],
    [new RunEnd('out-of-time'), 'out-of-time', 'out of time'],
  ])('keeps the finished rows and names the rest: %s', async (end, code, message) => {
    const never = async (): Promise<Reply> => Promise.withResolvers<Reply>().promise;
    const t = bench({ done: better, waits: never, 'waits too': never });
    const stop = new AbortController();
    const candidates = ['done', 'waits', 'waits too'].map(candidate);
    const reading = t.run({ candidates, signal: stop.signal });
    await flush();
    stop.abort(end);
    const answer = await reading;
    const rows = answer.ok ? answer.value.rows : [];

    expect(briefly(rows)).toEqual([
      ['done', 'measured', null],
      ['waits', 'not-measured', message],
      ['waits too', 'not-measured', message],
    ]);
    expect(rows[1]?.reason?.code).toBe(code);
    expect(t.told()).toEqual(['done']);
  });

  it('before the control row ended rejects with the reason: there is no base to show', async () => {
    const t = bench({ control: async () => Promise.withResolvers<Reply>().promise });
    const stop = new AbortController();
    const reading = t.run({ signal: stop.signal });
    await flush();
    const end = new RunEnd('cancelled');
    stop.abort(end);
    await expect(reading).rejects.toBe(end);
    await expect(t.run({ signal: stop.signal })).rejects.toBe(end);
  });

  it('hides no bug: what the work throws itself comes through', async () => {
    const t = bench({
      broken: () => {
        throw new Error('a bug');
      },
    });
    await expect(t.run({ candidates: [candidate('broken')] })).rejects.toThrow('a bug');
  });
});

describe('inside a held run', () => {
  it('tells each finished row, and the limit leaves the others by name and by count', async () => {
    const never = async (): Promise<Reply> => Promise.withResolvers<Reply>().promise;
    const t = bench({ good: better, waits: never, 'waits too': never });
    const time = fakeClock();
    const runs = createRuns({
      clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
      newId: () => 'r1',
    });
    const candidates = ['good', 'waits', 'waits too'].map(candidate);
    runs.start({
      command: 'rank',
      args: {},
      limit: { ms: 900_000, from: 'first-row' },
      work: async ({ runId, signal, report, expectRows }) => {
        expectRows(candidates.length);
        return t.run({ candidates, signal, runId, onRow: report });
      },
    });
    const wait = { waitMs: 45_000, signal: new AbortController().signal } as const;
    await time.advance(0);
    expect(await runs.read('r1', { ...wait, waitMs: 0 })).toMatchObject({
      value: { state: 'running', rows: [{ name: 'good' }], left: 2 },
    });
    await time.advance(899_999);
    const reading = runs.read('r1', wait);
    await time.advance(1);
    expect(await reading).toMatchObject({
      value: {
        ...{ state: 'finished', endedBy: 'out-of-time', rows: [{ name: 'good' }], left: 2 },
        result: {
          ok: true,
          value: {
            ok: true,
            value: {
              rows: [
                { name: 'good', status: 'measured' },
                { name: 'waits', reason: { code: 'out-of-time', message: 'out of time' } },
                { name: 'waits too', reason: { code: 'out-of-time', message: 'out of time' } },
              ],
            },
          },
        },
      },
    });
    expect(t.asked().every(({ runId }) => runId === 'r1')).toBe(true);
  });
});

describe('a measured row', () => {
  it('holds the changes as they were measured, the path and what was assumed', async () => {
    const path = { passives: [{ id: 7, name: 'Zeal' }], points: 3, pointsSpare: -1 };
    const t = bench({
      shocking: () => value({ notes: { path, assumed: ['Strength on the way'] } }),
    });
    const answer = await t.run({ candidates: [candidate('shocking')] });

    expect(answer.ok ? answer.value.rows[0] : null).toMatchObject({
      changes: [{ option: 'shocking' }, { option: 'conditionEnemyShocked', value: false }],
      assumed: ['measured with the shock off: its only source goes', 'Strength on the way'],
      ...{ path: path.passives, points: 3, pointsSpare: -1 },
    });
  });

  it('with a line PoB does not read or has no model for has no rank', async () => {
    const line = { of: 'a ring', line: 'Grants a Cat' };
    const gain = { after: { CombinedDPS: damage * 9 } };
    const t = bench({
      unread: () => value({ ...gain, notes: { notRead: [line] } }),
      unmodelled: () => value({ ...gain, notes: { noModel: [line] } }),
      harmless: () =>
        value({
          after: { CombinedDPS: damage * 2 },
          notes: { noModel: [{ ...line, line: 'Can be modified while Corrupted' }] },
        }),
    });
    const candidates = ['unread', 'unmodelled', 'harmless'].map(candidate);
    const answer = await t.run({ candidates });
    expect(answer.ok ? answer.value.rows : []).toMatchObject([
      { status: 'not-modelled', score: null },
      { status: 'not-modelled', score: null },
      { status: 'measured', score: 1 },
    ]);
  });
});
