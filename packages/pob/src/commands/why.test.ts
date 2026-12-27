// @layer unit
// The command `why`: the formula first whatever is measured, one number with `stats`, and what is refused. The engine is played, the formulas are the real ones of PoE2.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { ReadLine } from '../engine/explain-request.ts';
import type { BuildFacts, EngineRequest, PobValue } from '../engine/protocol.ts';
import { fromPassive, readLine } from '../why/why.testkit.ts';
import { bench, twoSetsWorld, xmlOf } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

type Lines = Readonly<Record<string, readonly ReadLine[]>>;

const hasRing = ({ items }: BuildFacts): boolean => items.some(({ slot }) => slot === 'Ring 1');
const hasPassive = ({ passives }: BuildFacts): boolean =>
  passives.allocated.some(({ id }) => id === 10);

const own = (value: number, modifier: string): ReadLine =>
  readLine(value, modifier, { source: { kind: 'character', of: 'Base' } });

const FLAT_LIFE = 'character/none/BASE/Life';
const INCREASED_LIFE = 'character/none/INC/Life';

/** 140 life of the character, 60 of a ring, 40% increased by a passive: 280. */
const lifeWorld = (over: Partial<World> = {}): World => ({
  ...twoSetsWorld({
    items: [
      equippedItem({
        ...{ slot: 'Ring 1', name: 'Doom Loop', base: 'Gold Ring', id: 'i0123456789ab' },
        lines: [{ text: '+60 to maximum Life', section: 'explicit', understood: true }],
      }),
    ],
    passives: {
      allocated: [
        {
          ...{
            id: 10,
            name: 'Heavy Buffer',
            type: 'Notable',
            ascendancy: null,
            isQuestReward: false,
            choice: null,
          },
          ...{ weaponSet: 0, lines: [] },
        },
      ],
      ...{ asked: [], unknown: [], questRewards: null },
    },
  }),
  moved: (facts) => ({
    Life: Math.round((hasRing(facts) ? 200 : 140) * (hasPassive(facts) ? 1.4 : 1)),
    ManaRegenRecovery: hasRing(facts) ? 12 : 8,
  }),
  lines: (facts) => ({
    [FLAT_LIFE]: [own(140, 'Life'), ...(hasRing(facts) ? [readLine(60, 'Life')] : [])],
    [INCREASED_LIFE]: hasPassive(facts)
      ? [readLine(40, 'Life', { source: fromPassive(10, 'Heavy Buffer') })]
      : [],
  }),
  ...over,
});

const PROVEN = 'Proven: the formula below makes the number of Path of Building';
const OFF_RING = [{ kind: 'empty', slot: 'Ring 1' }] as const;

/** What one call asks of the engine, the options of the game aside: they are read once. */
const sent = async (t: Bench, args: object): Promise<readonly EngineRequest['op'][]> => {
  const before = t.requests.length;
  await t.text('why', args);
  return t.requests
    .slice(before)
    .map(({ op }) => op)
    .filter((op) => op !== 'options');
};

const flat = (names: string, modifier: string, value: number): Lines => ({
  [`character/none/BASE/${names}`]: [own(value, modifier)],
});

type Case = {
  readonly output: string;
  readonly outputs: Readonly<Record<string, PobValue>>;
  readonly lines: Lines;
};
const FIRE: Case = {
  output: 'FireResist',
  outputs: { FireResist: 75, FireResistTotal: 84 },
  lines: {
    ...flat('FireResist/ElementalResist', 'FireResist', 84),
    ...flat('FireResistMax/ElementalResistMax', 'FireResistMax', 75),
  },
} as const;

describe('a formula of each kind', () => {
  const textOf = async ({ output, outputs, lines }: Case): Promise<string> => {
    const state = corpusState('p2-made-two-sets');
    const t = bench({ world: { state, moved: () => outputs, lines: () => lines } });
    return t.text('why', { build_id: await t.load(), output, measure_top: 0 });
  };

  it.each<Case>([
    FIRE,
    { output: 'Str', outputs: { Str: 50 }, lines: flat('Str', 'Str', 50) },
    {
      ...{ output: 'Armour', outputs: { Armour: 120 } },
      lines: flat('Armour/ArmourAndEvasion/Defences', 'Armour', 120),
    },
    { output: 'MovementSpeedMod', outputs: { MovementSpeedMod: 1 }, lines: {} },
    {
      ...{ output: 'TotalEHP', lines: {} },
      outputs: { TotalEHP: 60, TotalNumberOfHits: 3, totalEnemyDamageIn: 20 },
    },
  ])('$output is rebuilt from what was read', async (each) => {
    const text = await textOf(each);

    expect(text).toContain(PROVEN);
    expect(text).toContain(`Path of Building calls it ${each.output}`);
  });

  it('a cap is the first thing said after the number', async () => {
    expect((await textOf(FIRE)).split('\n')[1]).toMatch(
      /^At its cap of 75%: the lines make 84%, 9 points/u,
    );
  });
});

describe('an output with no text and no lines', () => {
  it('says so and measures the worn items', async () => {
    const t = bench({ world: lifeWorld() });
    const text = await t.text('why', { build_id: await t.load(), output: 'ManaRegenRecovery' });

    expect(text).toContain('\nNothing to show: Path of Building has no text and no lines for it\n');
    expect(text).toMatch(/Measured without it.*\n- Doom Loop.*: .*from 12 to 8, -4 \(-33\.\d+%\)/u);
    expect(text).toContain('so the worn items were taken in turn');
  });

  it.each([
    [0, 'is 0 here'],
    [Infinity, 'is infinite here'],
    ['Fire', 'is Fire here'],
  ])('of the value %s starts no run and says why nothing was measured', async (value, said) => {
    const t = bench({ world: lifeWorld({ moved: () => ({ ManaRegenRecovery: value }) }) });
    const args = { build_id: await t.load(), output: 'ManaRegenRecovery' };
    const text = await t.text('why', args);

    expect(text).toMatch(/\n- Nothing was measured: .* and a difference needs a number/u);
    expect(text).toContain(said);
    expect(t.pob.state().runs).toEqual([]);
  });
});

describe('a wrong call', () => {
  it('is bad-arguments with the closest three outputs, two second ends or two games', async () => {
    const t = bench({ world: lifeWorld() });
    const id = await t.load();
    const poe1 = await t.run('load', { xml: xmlOf('poe1') });
    const other = /b[0-9a-f]{12}/u.exec(JSON.stringify(poe1))?.[0] ?? '';
    const asked = { build_id: id, output: 'Life' };

    expect(await t.text('why', { ...asked, output: 'Lfie' })).toMatch(
      /^bad-arguments: PoB does not compute Lfie here, .*\nhint: the closest names: [^,]+, [^,]+, [^,]+$/u,
    );
    expect(await t.text('why', { ...asked, changes: OFF_RING, against_id: id })).toMatch(
      /^bad-arguments: .*two ways to a second state/u,
    );
    expect(await t.text('why', { ...asked, changes: OFF_RING, measure_top: 3 })).toMatch(
      /^bad-arguments: .*`measure_top` above 0 goes with neither/u,
    );
    expect(await t.text('why', { ...asked, against_id: other })).toMatch(
      /^bad-arguments: The two builds are of two games/u,
    );
    expect(t.pob.state().runs).toEqual([]);
  });

  it('for the damage of a build with no skill names how to get one', async () => {
    const t = bench({ world: twoSetsWorld({ mainSkill: null }) });

    expect(await t.text('why', { build_id: await t.load(), output: 'damage' })).toMatch(
      /^bad-arguments: There is no damage to explain: no main skill/u,
    );
  });
});

describe('a slow measurement', () => {
  it('leaves the formula in the first answer and the rest to the run', async () => {
    const gate = Promise.withResolvers<null>();
    let seen = 0;
    const t = bench({
      world: lifeWorld(),
      before: async ({ op, ...request }) => {
        const isRow = op === 'try' && 'changes' in request && request.changes.length > 0;
        seen += isRow ? 1 : 0;
        return isRow && seen === 2 ? gate.promise : null;
      },
    });
    const id = await t.load();
    const early = t.text('why', { build_id: id, output: 'Life', wait_s: 10 });
    await flush(200);
    await t.advance(10_000);
    const first = await early;

    expect(first).toContain(PROVEN);
    expect(first).toContain('In the formula (calculated');
    expect(first).toContain(
      '- Heavy Buffer (passive 10): 80 (28.57% of the number) in the formula',
    );
    expect(first).toMatch(/- NOT FINISHED: 1 of 2 measurements done, 1 left\..*`run_id` r1/u);

    gate.resolve(null);
    const rest = await t.text('run', { run_id: 'r1' });
    expect(rest).not.toContain('NOT FINISHED');
    expect(rest).toContain(PROVEN);
    expect(rest).toMatch(
      /Measured without it.*\n- Doom Loop.*: .*from 280 to 196.*\n(?: {2}.*\n)*- Heavy Buffer: .*from 280 to 200/u,
    );
  });

  it('answers the formula with no wait at all', async () => {
    const t = bench({ world: lifeWorld() });
    const text = await t.text('why', { build_id: await t.load(), output: 'Life', wait_s: 0 });

    expect(text).toContain(PROVEN);
    expect(text).toContain('NOT FINISHED');
    await flush(200);
  });
});

describe('no measurement', () => {
  it('is one single request and no run, and a fifth run answers the formula and waits with the worth', async () => {
    const t = bench({
      world: lifeWorld(),
      before: async ({ op }) => (op === 'try' ? new Promise<null>(() => undefined) : null),
    });
    const id = await t.load();
    const asked = { build_id: id, output: 'Life' };
    const loaded = t.runIds.length;

    expect(await sent(t, { ...asked, measure_top: 0 })).toEqual(['explain']);
    expect(await sent(t, { ...asked, against_id: id })).toEqual(['explain']);
    expect(
      (await sent(t, { ...asked, changes: OFF_RING })).filter((op) => op === 'explain'),
    ).toHaveLength(1);
    expect(new Set(t.runIds.slice(loaded))).toEqual(new Set([undefined]));
    expect(t.pob.state().runs).toEqual([]);

    for (const output of ['Life', 'ManaRegenRecovery', 'damage', 'TotalEHP']) {
      await t.text('why', { build_id: id, output, wait_s: 0 });
    }
    const fifth = await t.text('why', { ...asked, measure_top: 5, wait_s: 0 });
    expect(fifth).toContain(PROVEN);
    expect(fifth).toMatch(/- WAITS FOR ITS TURN behind 4 runs/u);
    expect(t.pob.state().runs).toHaveLength(5);
  });

  it('a full line of runs leaves the worth out with the reason', async () => {
    const t = bench({ world: lifeWorld() });
    const id = await t.load();
    t.market.market.price.hold();
    await Promise.all(
      Array.from({ length: 68 }, async (_, i) =>
        t.run('price', { text: `item ${String(i)}`, game: 'poe2', wait_s: 0 }),
      ),
    );

    const text = await t.text('why', { build_id: id, output: 'Life' });
    expect(text).toContain(PROVEN);
    expect(text).toMatch(/- Not measured: `why` was not started: 4 runs are at work/u);
    expect(t.pob.state().runs).toHaveLength(68);
    await t.pob.stop();
  });
});

describe('the basis', () => {
  it('stands in every answer and the value is the one of stats', async () => {
    const minion = mainSkill('Raise Zombie', { minion: 'Zombie' });
    const worlds: readonly World[] = [
      lifeWorld(),
      twoSetsWorld({ mainSkill: mainSkill('Flameblast', { showsAverage: true }) }),
      { ...twoSetsWorld({ mainSkill: minion }), moved: () => ({ 'Minion.CombinedDPS': 321 }) },
    ];
    const said: string[] = [];
    for (const world of worlds) {
      const t = bench({ world });
      const id = await t.load();
      const stats = await t.text('stats', { build_id: id });
      const why = await t.text('why', { build_id: id, output: 'damage', measure_top: 0 });
      const figure = why.split(/, (?:not per second|Path of Building)/u)[0] ?? '';

      expect(stats).toContain(figure);
      expect(why).toContain('What these numbers stand on:');
      said.push(figure);
    }

    expect(said).toEqual([
      expect.stringMatching(/everything the skill does per second: /u),
      expect.stringMatching(/^Flameblast, damage of one use: /u),
      expect.stringMatching(/^Raise Zombie by one Zombie, everything .*: 321$/u),
    ]);
  });
});

it('explains the hits of one weapon where each use hits with both, and says so', async () => {
  const skill = mainSkill('Sunder', { showsAverage: true });
  const both = { HitsWithBothWeapons: true, TotalDotDPS: 0, CombinedDPS: 100 };
  const t = bench({ world: { ...twoSetsWorld({ mainSkill: skill }), moved: () => both } });
  const asked = { build_id: await t.load(), output: 'damage', measure_top: 0 };
  expect(await t.text('why', asked)).toMatch(
    /^Sunder, damage of one use by one weapon, the mean of the two: one use deals both: 100/u,
  );
});

describe('a second end', () => {
  it('by changes tells what went, the terms that moved and the row of the whole build', async () => {
    const t = bench({ world: lifeWorld() });
    const text = await t.text('why', {
      ...{ build_id: await t.load(), output: 'Life', changes: OFF_RING },
    });

    expect(text).toMatch(/^Life: from 280 to 196/u);
    expect(text).toContain('Lines that went:\n- Doom Loop');
    expect(text).toContain('Terms of the formula that moved:');
    expect(text).toContain('What the changes do to the whole build:');
    expect(text).not.toContain('Heavy Buffer');
  });

  it('by another build tells the same lines, and the same id moves nothing', async () => {
    const t = bench({ world: lifeWorld() });
    const id = await t.load();
    const made = await t.text('change', { build_id: id, changes: OFF_RING });
    const later = /New build (b[0-9a-f]{12})/u.exec(made)?.[1] ?? '';
    const asked = { build_id: later, output: 'Life' };
    const text = await t.text('why', { ...asked, against_id: id });

    expect(text).toMatch(/^Life: from 280 to 196/u);
    expect(text).toContain('Lines that went:\n- Doom Loop');
    expect(text).not.toContain('What the changes do to the whole build');
    expect(await t.run('why', { ...asked, against_id: later })).toMatchObject({
      ok: true,
      data: { moved: { still: { code: 'same-as-now' } } },
    });
  });

  it('refuses a change PoB does not take', async () => {
    const refused = { code: 'does-not-fit', message: 'a bow fits no ring slot' } as const;
    const t = bench({ world: lifeWorld({ told: () => ({ refused }) }) });
    const args = { build_id: await t.load(), output: 'Life', changes: OFF_RING };

    expect(await t.text('why', args)).toMatch(/^does-not-fit: a bow fits no ring slot\./u);
  });
});

describe('a long answer', () => {
  it('starts the sources over the limit on a page of their own, and reads that page off the run that is done', async () => {
    const wells = Array.from({ length: 40 }, (_, at) =>
      readLine(25, 'Life', { source: fromPassive(at + 100, `Well ${String(at)}`) }),
    );
    const t = bench({
      world: lifeWorld({ moved: () => ({ Life: 1000 }), lines: () => ({ [FLAT_LIFE]: wells }) }),
    });
    const args = { build_id: await t.load(), output: 'Life', measure_top: 2 };
    const first = await t.text('why', args);
    const asked = t.requests.length;
    const second = await t.text('why', { ...args, page: 2 });

    expect(first).toContain('Page 1 of 2, ');
    expect(first).toContain('left out here, 28 of 40 sources, on the last pages');
    expect(first).not.toContain('The other sources with lines in the formula');
    expect(second).toContain('The other sources with lines in the formula:');
    expect(second).toContain('What these numbers stand on:');
    expect([first, second].every((text) => text.length <= TEXT_LIMIT)).toBe(true);
    expect(t.requests).toHaveLength(asked);
    expect(t.pob.state().runs).toHaveLength(1);
  });
});
