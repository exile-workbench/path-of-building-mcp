// @layer unit. S41 R7, R13, R16, R17, R20 to R26, AC19, T1.5, T12.1: many candidates and lists by name in order, as a run that outlives its call, is joined, cut, ended and read again.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { TEXT_LIMIT } from '../answers/cut.ts';
import type { Change, ListRow } from '../engine/protocol.ts';
import type { Told } from './candidates.testkit.ts';
import { addedIdsOf, bench, stagedFacts, twoSetsWorld, untilGone } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

const take = (passive: string) => ({ changes: [{ kind: 'passive', add: passive }] }) as const;

const idsOf = addedIdsOf;

/** Heavy Buffer is best and breaks, Blood Rush is good, Constricting Command is refused by PoB. */
const told = (changes: readonly Change[]): Told => {
  const ids = idsOf(changes);
  if (ids.includes(12)) {
    return { refused: { code: 'does-not-fit', message: 'no way leads to it' } };
  }
  return ids.includes(10)
    ? { outputs: { CombinedDPS: 3000, ColdResist: -60, MissingColdResist: 65 } }
    : { outputs: ids.includes(11) ? { CombinedDPS: 1300 } : {} };
};

const world = (over: Partial<World> = {}): World => ({ ...twoSetsWorld(), told, ...over });

/** Every candidate after the first `free` hangs until its run ends. */
const hanging = (free: number): Bench => {
  let seen = 0;
  return bench({
    world: world(),
    before: async (request, signal) => {
      await Promise.resolve();
      if (request.op !== 'try' || request.changes.length === 0) {
        return null;
      }
      seen += 1;
      return seen > free ? untilGone(signal) : null;
    },
  });
};

describe('the trees of another build', () => {
  it('are read from one save of it, however many stages are asked', async () => {
    const t = bench({ world: { ...world(), state: twoSetsWorld(stagedFacts()).state } });
    const [id, guide] = [await t.load('mine'), await t.load('guide')];
    const saves = () =>
      t.requests.filter(
        (each) => each.op === 'measure' && each.changes.some(({ kind }) => kind === 'sets'),
      );
    // Stages it has not: the texts of this bench hold no tree to cut out.
    await t.text('rank', {
      build_id: id,
      candidates: ['Maps', 'Bosses', 'Sanctum'].map((stage) => ({
        changes: [{ kind: 'tree', from_build_id: guide, stage }],
      })),
    });
    expect(saves()).toHaveLength(1);
  });
});

const DataSchema = z.object({
  rows: z.array(
    z.object({
      rank: z.number().nullable(),
      part: z.string(),
      row: z.object({ name: z.string(), status: z.string() }),
    }),
  ),
  counts: z.unknown(),
});

const rowsOf = async (t: Bench, args: object) => {
  const answer = await t.run('rank', args);
  return DataSchema.parse(answer.ok ? answer.data : null).rows.map(
    ({ rank, part, row }) => `${String(rank)} ${part} ${row.name} ${row.status}`,
  );
};

describe('rank', () => {
  it('puts what breaks nothing first, then what breaks, then what has no rank, and says the best in its first line', async () => {
    const t = bench({ world: world() });
    const args = {
      build_id: await t.load(),
      candidates: ['Heavy Buffer', 'Constricting Command', 'Blood Rush'].map(take),
    };
    const text = await t.text('rank', args);

    expect(text).toMatch(
      /^The best that breaks nothing: passive Blood Rush, score \+\d+\.\d+%\nOffered 3: measured 2, refused 1, /u,
    );
    expect(text).toContain('A control row that changes nothing moved nothing');
    expect(await rowsOf(t, args)).toEqual([
      '1 clean passive Blood Rush measured',
      '2 breaks passive Heavy Buffer measured',
      'null refused passive Constricting Command refused',
    ]);
    const [best, bad, refused, basis] = [
      '1. passive Blood Rush',
      '2. passive Heavy Buffer',
      '- passive Constricting Command',
      'What these numbers stand on:',
    ].map((part) => text.indexOf(`\n${part}`));
    expect([best, bad, refused, basis]).toEqual(
      [best, bad, refused, basis].toSorted((a = 0, b = 0) => a - b),
    );
    expect(best).toBeGreaterThan(0);
    expect(text).toContain('BREAKS Cold resistance');
  });

  it('a list by name names its rows by itself and orders passives by their score a point', async () => {
    const row = (name: string, id: number): ListRow => ({
      ...{ name, marks: [] },
      changes: [{ kind: 'passive', act: 'add', weaponSet: 0, path: [{ id: 1 }, { id }] }],
    });
    const rows = [row('Heavy Buffer', 10), row('Blood Rush', 11)];
    const note = 'Notables up to 5 steps away';
    const t = bench({ world: world({ named: () => ({ rows, note }) }) });
    const id = await t.load();
    const text = await t.text('rank', { build_id: id, list: { list: 'passives', within: 5 } });

    expect(text).toMatch(/^The best that breaks nothing: Blood Rush, score \+\d+\.\d+% per point/u);
    expect(text).toContain('Notables up to 5 steps away');
    expect(text).toContain('2 points, 3 left after them: Attribute, Blood Rush');
  });

  it('an empty list says why and never reads as a table', async () => {
    const t = bench({
      world: world({ named: () => ({ rows: [], note: 'no item of this build can be anointed' }) }),
    });

    expect(await t.text('rank', { build_id: await t.load(), list: { list: 'anoints' } })).toMatch(
      /^Nothing to rank: no item of this build can be anointed\nOffered 0: measured 0, /u,
    );
  });

  it('tells what every row leaves behind once above the table, an anoint as the one replaced', async () => {
    const worn = 'Allocates Constricting Command';
    const leftBehind = [{ kind: 'anoint', text: worn }] as const;
    const row = (name: string, notable: number): ListRow => ({
      ...{ name, marks: [] },
      changes: [{ kind: 'anoint', slot: 'Amulet', line: 1, notable }],
    });
    const rows = [row('Heavy Buffer', 10), row('Blood Rush', 11)];
    const t = bench({
      world: world({
        named: () => ({ rows, note: null }),
        told: (changes) =>
          changes.length === 0 ? {} : { outputs: { CombinedDPS: 1300 }, notes: { leftBehind } },
      }),
    });
    const id = await t.load();
    const text = await t.text('rank', { build_id: id, list: { list: 'anoints' } });

    const told = text.indexOf('\nEach row replaces the anoint Constricting Command\n');
    expect(told).toBeGreaterThan(0);
    expect(text.indexOf('\n1. ')).toBeGreaterThan(told);
    expect(text).not.toContain('Left behind');

    const mixed = [
      { name: 'an anoint', changes: [{ kind: 'anoint', notable: 'Blood Rush' }] },
      { name: 'no amulet', changes: [{ kind: 'empty', slot: 'Amulet' }] },
    ];
    expect(await t.text('rank', { build_id: id, candidates: mixed })).toContain(
      `\nOf every row that changes the build: Left behind on the worn item, not in these numbers: anoint ${worn}\n`,
    );
  });

  it('a rank in which every row is refused says that none has a rank, and why each', async () => {
    const t = bench({ world: world() });
    const text = await t.text('rank', {
      build_id: await t.load(),
      candidates: [take('Constricting Command'), take('Nonsense')],
    });

    expect(text).toMatch(/^None of the 2 rows has a rank: each one below says why/u);
    expect(text).toContain('no way leads to it');
    expect(text).toContain('no passive "Nonsense"');
  });

  it('a list that is too long says how it gets shorter', async () => {
    const t = bench({
      world: world({
        named: () => ({
          refused: {
            code: 'too-many',
            message: 'the list passives holds 1626 rows, more than 1500: narrow it with `within`',
          },
        }),
      }),
    });

    expect(
      await t.text('rank', {
        build_id: await t.load(),
        list: { list: 'passives', within: 5, small: true },
      }),
    ).toBe(
      'too-many: The list passives holds 1626 rows, more than 1500: narrow it with `within`. Nothing was measured.\nhint: a smaller `within` takes passives nearer to the tree alone, without `small` only notables and keystones are listed',
    );
  });

  it('a full group names the argument that makes room, of the list and of a change', async () => {
    const refused = {
      code: 'group-full',
      message: 'the skill group 1 is full',
      names: ['Retreat II', 'Brutality I'],
    } as const;
    const t = bench({
      world: world({ named: () => ({ refused }) }),
      before: async (request) =>
        Promise.resolve(
          request.op === 'list' && 'candidates' in request.ask
            ? { ok: true, value: { rows: [{ name: 'a sixth', refused }], note: null } }
            : null,
        ),
    });
    const id = await t.load();
    const skill = 'Lightning Arrow';

    expect(await t.text('rank', { build_id: id, list: { list: 'supports', skill } })).toContain(
      'hint: name the one to take out in `list.replace`: Retreat II, Brutality I',
    );
    const add = [{ kind: 'gem', skill, add: 'Bloodlust' }];
    const inChange =
      'name the one to take out in `replace` of the change and the new gem in `with` instead of `add`: Retreat II, Brutality I';
    expect(await t.text('try', { build_id: id, changes: add })).toContain(`hint: ${inChange}`);
    expect(await t.text('rank', { build_id: id, candidates: [{ changes: add }] })).toContain(
      inChange,
    );
  });

  it('takes exactly one of candidates and list, and no build that is held no more', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const both = { candidates: [take('Blood Rush')], list: { list: 'anoints' } };

    expect(await t.text('rank', { build_id: id })).toMatch(/^bad-arguments: /u);
    expect(await t.text('rank', { build_id: id, ...both })).toMatch(/^bad-arguments: /u);
    expect(
      await t.text('rank', { build_id: 'b000000000000', candidates: [take('Blood Rush')] }),
    ).toMatch(/^unknown-build: /u);
    expect(t.pob.state().runs).toEqual([]);
  });

  it('cut at 12,000 characters it loses rows, says so and keeps what the numbers stand on', async () => {
    const t = bench({ world: world() });
    const candidates = Array.from({ length: 150 }, (_, at) => ({
      name: `candidate number ${String(at)} ${'x'.repeat(60)}`,
      changes: take('Blood Rush').changes,
    }));
    const text = await t.text('rank', { build_id: await t.load(), candidates, rows: 150 });

    expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
    const told = text.split('\n').filter((line) => line.includes('candidate number'));
    expect(told.length).toBeLessThan(150);
    expect(text).toContain('with those names as `candidates`, or fewer at once');
    expect(text).toContain('What these numbers stand on:');
    expect(text).toContain('Enemy states set in the config');
  });
});

describe('an unknown name', () => {
  it('is a row with the closest names in rank and a refusal in try', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const wrong = take('Heavy Bufer');

    const ranked = await t.text('rank', { build_id: id, candidates: [wrong, take('Blood Rush')] });
    expect(ranked).toMatch(/^The best that breaks nothing: passive Blood Rush/u);
    expect(ranked).toMatch(
      /passive Heavy Bufer: refused.*no passive "Heavy Bufer".*"Heavy Buffer"/u,
    );
    expect(await t.text('try', { build_id: id, ...wrong })).toMatch(
      /^unknown-passive: .*no passive "Heavy Bufer"\.\nhint: the closest ones: "Heavy Buffer"/u,
    );
  });
});

describe('a rank that outlives its call', () => {
  const candidates = ['Blood Rush', 'Heavy Buffer'].map(take);

  it('answers what is done within the wait, and run answers the rest to anyone, twice', async () => {
    const { promise: gate, resolve: free } = Promise.withResolvers<undefined>();
    let seen = 0;
    const t = bench({
      world: world(),
      before: async (request) => {
        if (request.op === 'try' && request.changes.length > 0) {
          seen += 1;
          await (seen === 2 ? gate : Promise.resolve());
        }
        return null;
      },
    });
    const id = await t.load();
    const early = t.text('rank', { build_id: id, candidates, wait_s: 10 });
    await flush(200);
    await t.advance(10_000);
    expect(await early).toMatch(
      /^The best so far that breaks nothing: passive Blood Rush, .*\nNOT FINISHED: 1 of 2 rows done, 1 left\..*`run` with `run_id` r1/u,
    );
    expect(await early).toContain('What these numbers stand on:');

    free(undefined);
    const [first, second] = await Promise.all([
      t.text('run', { run_id: 'r1' }),
      t.text('run', { run_id: 'r1' }),
    ]);
    expect(first).toMatch(/^The best that breaks nothing: passive Blood Rush, /u);
    expect(first).toContain('2. passive Heavy Buffer');
    expect(first).not.toContain('NOT FINISHED');
    expect(second).toBe(first);
    expect(new Set(t.runIds.filter((runId) => runId !== undefined))).toEqual(new Set(['r1']));
  });

  it('leaves one line in the log with what a cache would have had, and nothing of the caller', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const three = { candidates: [...candidates, take('Constricting Command')], build_id: id };
    await t.text('rank', { ...three, by: 'TotalEHP' });
    await t.text('rank', three);
    await t.advance(86_400_000);
    await t.text('rank', three);

    const line = { msg: 'pob.held-run', command: 'rank', game: 'poe2', engines: 1, rows: 2 };
    expect(t.logged).toEqual([
      { ...line, repeated24h: 0, tookMs: 0 },
      { ...line, repeated24h: 2, tookMs: 0 },
      { ...line, repeated24h: 0, tookMs: 0 },
    ]);
  });

  it('goes on when its caller is gone, and an equal call joins it', async () => {
    const t = hanging(1);
    const id = await t.load();
    const caller = new AbortController();
    const left = t.run('rank', { build_id: id, candidates }, caller.signal);
    await flush(200);
    caller.abort(new Error('the caller left'));
    await expect(left).rejects.toThrow('the caller left');

    const again = await t.text('rank', { candidates, build_id: id, wait_s: 0 });
    expect(again).toContain('`run_id` r1');
    expect(t.pob.state().runs).toHaveLength(1);
  });

  it('cancel ends it for everyone and keeps what was measured', async () => {
    const t = hanging(1);
    const id = await t.load();
    const waiting = t.text('rank', { build_id: id, candidates });
    await flush(200);
    const ended = await t.text('run', { run_id: 'r1', cancel: true });

    expect(ended).toMatch(
      /^The best so far that breaks nothing: passive Blood Rush, .*\nCANCELLED: 1 of 2 rows done, 1 left, and those are not measured/u,
    );
    expect(await waiting).toBe(ended);
    expect(t.pob.state().runs).toMatchObject([{ state: 'cancelled' }]);
  });

  it('its time over is an answer too, 15 minutes after its first row', async () => {
    const t = hanging(1);
    const id = await t.load();
    await t.text('rank', { build_id: id, candidates, wait_s: 0 });
    await flush(200);
    await t.advance(900_000);

    expect(await t.text('run', { run_id: 'r1' })).toContain('OUT OF TIME: 1 of 2 rows done');
  });

  it('a run id of yesterday is refused with what can be done', async () => {
    const t = bench({ world: world() });

    expect(await t.text('run', { run_id: 'r0123456789ab' })).toMatch(/^unknown-run: .*\nhint: /u);
  });

  it('four runs stand at once and a fifth is refused with their ids', async () => {
    const t = hanging(0);
    const id = await t.load();
    const started = await Promise.all(
      ['Blood Rush', 'Heavy Buffer', 'Twin Star', 'Constricting Command', 'Other'].map(
        async (name) => t.text('rank', { build_id: id, candidates: [take(name)], wait_s: 0 }),
      ),
    );

    expect(started.slice(0, 4).every((text) => text.startsWith('NOT FINISHED'))).toBe(true);
    expect(started[4]).toMatch(/^busy: .*r1.*r2.*r3.*r4/su);
  });

  it('the stop of the daemon ends it, and its caller hears so', async () => {
    const t = hanging(1);
    const id = await t.load();
    const waiting = t.text('rank', { build_id: id, candidates });
    await flush(200);
    await t.pob.stop();

    expect(await waiting).toContain('CUT SHORT, the program is stopping: 1 of 2 rows done');
  });

  it('a base that cannot be measured is a refusal, not a table', async () => {
    const t = bench({
      world: world(),
      before: async (request) => {
        await Promise.resolve();
        return request.op === 'try'
          ? { ok: false, code: 'engine-died', message: 'it died', printed: [] }
          : null;
      },
    });

    expect(await t.text('rank', { build_id: await t.load(), candidates })).toMatch(
      /^engine-died: /u,
    );
  });
});
