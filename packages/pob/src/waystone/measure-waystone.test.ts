// @layer unit. S41 R38, AC61, AC62: a waystone measured on a played engine: what is asked, what is held, and what a refusal says.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState } from '../answers/answers.testkit.ts';
import type { PobBuild } from '../builds/build.ts';
import { notesOf } from '../commands/candidates.testkit.ts';
import type { EngineReply } from '../engine/ask.ts';
import type { Change, EngineRequest, Measured, Outputs } from '../engine/protocol.ts';
import { measureWaystone, type WaystoneDeps } from './measure-waystone.ts';
import { waystoneDeps } from './waystone.testkit.ts';

const DAMAGE = '20% increased Monster Damage';
const CHAINS = 'Players are periodically Cursed with Temporal Chains';
const ACCURACY = 'Monsters have 10% increased Accuracy Rating';
const LOOT = '12% increased Pack Size';
const UNMEASURED = 'Monsters fire 2 additional Projectiles';

const { facts } = corpusState('p2-made-two-sets');

const textOf = (changes: readonly Change[]): string =>
  changes.map((change) => ('text' in change ? change.text : change.kind)).join('\n');

/** More enemy damage costs a fifth of the hits, the curse a tenth of the damage. */
const outputsAfter = (changes: readonly Change[]): Outputs => {
  const text = textOf(changes);
  return new Map([
    ['TotalNumberOfHits', text.includes('increased damage') ? 8 : 10],
    ['CombinedDPS', text.includes('Temporal Chains') ? 90 : 100],
  ]);
};

const measuredOf = (xml: string, changes: readonly Change[]): Measured => ({
  ...{ xml, facts, writesRefused: 0 },
  outputs: outputsAfter(changes),
});

/** `unread` = the text of a line PoB does not understand. */
const played = (request: EngineRequest, unread: string | null = null): EngineReply => {
  switch (request.op) {
    case 'measure':
      return { ok: true, value: measuredOf(request.xml, request.changes) };
    case 'probe': {
      const rows = request.probes.map((changes) => ({
        ...{ ok: true as const, outputs: outputsAfter(changes) },
      }));
      return { ok: true, value: { base: outputsAfter([]), rows } };
    }
    case 'try': {
      const notRead = request.changes.flatMap((change) =>
        change.kind === 'custom-mods' && textOf([change]) === unread
          ? [{ of: change.title, line: unread }]
          : [],
      );
      const [base, after] = [measuredOf(request.xml, []), measuredOf(request.xml, request.changes)];
      return {
        ok: true,
        value: { base, after, notes: { ...notesOf(request.changes), notRead } },
      };
    }
    case 'explain':
    case 'import':
    case 'list':
    case 'names':
    case 'options':
    case 'read-listing':
    case 'weights':
      throw new Error(`no waystone asks for ${request.op}`);
  }
};

type Bench = { readonly deps: WaystoneDeps; readonly requests: EngineRequest[] };

const bench = (
  answer: (request: EngineRequest) => EngineReply = played,
  builds: readonly PobBuild[] = [buildOf('poe2')],
): Bench => {
  const requests: EngineRequest[] = [];
  const deps = waystoneDeps(builds, async (request) => {
    requests.push(request);
    return Promise.resolve(answer(request));
  });
  return { deps, requests };
};

const buildId = buildOf('poe2').id;
const ops = ({ requests }: Bench): readonly string[] => requests.map(({ op }) => op);

describe('a waystone on a held build', () => {
  it('answers each line in its order, and the whole map as one state', async () => {
    const { deps } = bench();
    const lines = [LOOT, DAMAGE, UNMEASURED, CHAINS, ACCURACY];

    expect(await measureWaystone(deps, { buildId, lines })).toEqual({
      ok: true,
      value: {
        modifiers: [
          { line: LOOT, kind: 'loot' },
          {
            ...{ line: DAMAGE, kind: 'measured' },
            ...{ hitsLostPct: 20, damageLostPct: 0, recoveryLostPct: 0 },
          },
          { line: UNMEASURED, kind: 'not-measured' },
          {
            ...{ line: CHAINS, kind: 'measured' },
            ...{ hitsLostPct: 0, damageLostPct: 10, recoveryLostPct: 0, atLeast: true },
          },
          { line: ACCURACY, kind: 'no-effect' },
        ],
        whole: { hitsLostPct: 20, damageLostPct: 10, unmeasured: 1, atLeast: true },
      },
    });
  });

  it('puts a line that stands twice into the whole map twice, and measures it alone once', async () => {
    const t = bench();
    const once = await measureWaystone(t.deps, { buildId, lines: [DAMAGE] });
    const twice = await measureWaystone(t.deps, { buildId, lines: [DAMAGE, DAMAGE] });
    const maps = t.requests.flatMap((request) => (request.op === 'try' ? [request.changes] : []));

    expect(ops(t)).toEqual(['measure', 'probe', 'try', 'try']);
    expect(maps.map(({ length }) => length)).toEqual([1, 2]);
    expect(once).not.toMatchObject({ value: { whole: { atLeast: true } } });
    expect(twice).toMatchObject({
      value: { modifiers: [{ hitsLostPct: 20 }, { hitsLostPct: 20 }] },
    });
  });

  it('tells a line PoB does not read from one that moves nothing', async () => {
    const unread = 'Nearby enemies have 10% increased accuracy rating';
    const { deps } = bench((request) => played(request, unread));
    const answer = await measureWaystone(deps, { buildId, lines: [DAMAGE, ACCURACY] });

    expect(answer).toMatchObject({
      value: {
        modifiers: [{ kind: 'measured' }, { line: ACCURACY, kind: 'not-measured' }],
        whole: { unmeasured: 1 },
      },
    });
  });

  it('asks the engine for nothing when no line sets anything', async () => {
    const t = bench();

    expect(await measureWaystone(t.deps, { buildId, lines: [LOOT, UNMEASURED] })).toMatchObject({
      value: { whole: { hitsLostPct: 0, damageLostPct: 0, unmeasured: 1 } },
    });
    expect(ops(t)).toEqual([]);
  });
});

describe('what was measured once', () => {
  it('is not measured again: the same map asks nothing, another one only for its new modifier', async () => {
    const t = bench();
    const first = await measureWaystone(t.deps, { buildId, lines: [DAMAGE, CHAINS] });
    expect(ops(t)).toEqual(['measure', 'probe', 'try']);

    expect(await measureWaystone(t.deps, { buildId, lines: [DAMAGE, CHAINS] })).toEqual(first);
    expect(ops(t)).toEqual(['measure', 'probe', 'try']);

    await measureWaystone(t.deps, { buildId, lines: [DAMAGE, ACCURACY] });
    const probes = t.requests.flatMap((request) => (request.op === 'probe' ? request.probes : []));
    expect(ops(t)).toEqual(['measure', 'probe', 'try', 'probe', 'try']);
    expect(probes.map(textOf)).toEqual([
      'Nearby enemies deal 20% increased damage',
      'You are cursed with Temporal Chains',
      'Nearby enemies have 10% increased accuracy rating',
    ]);

    // Both modifiers are known, only their map is new.
    await measureWaystone(t.deps, { buildId, lines: [CHAINS, ACCURACY] });
    expect(ops(t).slice(5)).toEqual(['try']);
  });

  it('is kept apart by roll and by build', async () => {
    const other = buildOf('poe2', { id: 'b000000000001' });
    const t = bench(played, [buildOf('poe2'), other]);
    await measureWaystone(t.deps, { buildId, lines: [DAMAGE] });
    await measureWaystone(t.deps, { buildId, lines: ['21% increased Monster Damage'] });
    await measureWaystone(t.deps, { buildId: other.id, lines: [DAMAGE] });

    expect(ops(t)).toEqual(['measure', 'probe', 'try', 'probe', 'try', 'measure', 'probe', 'try']);
  });

  it('is bounded: the fifth build lets the one go that was asked longest ago', async () => {
    const builds = ['0', '1', '2', '3', '4'].map((at) =>
      buildOf('poe2', { id: `b00000000000${at}` }),
    );
    const { deps } = bench(played, builds);
    for (const { id } of builds) {
      await measureWaystone(deps, { buildId: id, lines: [DAMAGE] });
      await measureWaystone(deps, { buildId: 'b000000000000', lines: [DAMAGE] });
    }

    expect([...deps.held.keys()]).toEqual([
      'b000000000002',
      'b000000000003',
      'b000000000004',
      'b000000000000',
    ]);
  });

  it('is bounded within a build, and what was dropped is measured again', async () => {
    const t = bench();
    const lines = Array.from(
      { length: 501 },
      (_, at) => `${String(at + 1)}% increased Monster Damage`,
    );
    await measureWaystone(t.deps, { buildId, lines });

    const held = t.deps.held.get(buildId);
    expect(held?.modifiers.size).toBe(500);
    expect(held?.modifiers.has('1% increased Monster Damage')).toBe(false);
  });
});

describe('a waystone that cannot be measured', () => {
  it('names a build that is not held, and one of the other game', async () => {
    const poe1 = buildOf('poe1', { id: 'b000000000001' });
    const { deps } = bench(played, [poe1]);

    expect(await measureWaystone(deps, { buildId, lines: [DAMAGE] })).toEqual({
      ok: false,
      error: `No build "${buildId}" is held.`,
    });
    expect(await measureWaystone(deps, { buildId: poe1.id, lines: [DAMAGE] })).toEqual({
      ok: false,
      error: 'Build b000000000001 is a build of Path of Exile 1, and only PoE2 has waystones.',
    });
  });

  it('says why when the engine is busy, holds nothing of it, and answers the next time', async () => {
    const answers: ('busy' | 'played')[] = ['played', 'played', 'busy'];
    const { deps } = bench((request) =>
      answers.shift() === 'busy'
        ? { ok: false, code: 'busy', message: '16 requests wait', printed: [] }
        : played(request),
    );

    expect(await measureWaystone(deps, { buildId, lines: [DAMAGE] })).toEqual({
      ok: false,
      error: `Build ${buildId} was not measured: 16 requests wait`,
    });
    expect(await measureWaystone(deps, { buildId, lines: [DAMAGE] })).toMatchObject({ ok: true });
  });

  it('takes no number of an engine that reads the build itself otherwise', async () => {
    const { deps } = bench((request) =>
      request.op === 'probe'
        ? { ok: true, value: { base: new Map([['TotalNumberOfHits', 11]]), rows: [] } }
        : played(request),
    );

    expect(await measureWaystone(deps, { buildId, lines: [DAMAGE] })).toMatchObject({ ok: false });
  });

  it('says what PoB refused', async () => {
    const { deps } = bench((request) =>
      request.op === 'try'
        ? { ok: true, value: { refused: { code: 'unknown-option', message: 'no such option' } } }
        : played(request),
    );

    expect(await measureWaystone(deps, { buildId, lines: [DAMAGE] })).toEqual({
      ok: false,
      error: 'Path of Building did not take the map: no such option',
    });
  });
});
