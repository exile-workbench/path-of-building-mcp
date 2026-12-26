// @layer unit. `upgrades` for one slot over the fake market: what its plan is made of, and what stops it before any search.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { NO_GEAR_FACTS } from '../engine/squire-facts.testkit.ts';
import { RunEnd } from '../runs/runs.ts';
import { recordedRates, refusal } from './market.testkit.ts';
import type { LookedSlot, UpgradeAsk, UpgradeParts, Upgrades } from './upgrade-types.ts';
import { createUpgrades } from './upgrades.ts';
import { upgradeWorld, worn, type UpgradeWorld } from './upgrades.testkit.ts';

type More = {
  readonly ask?: Partial<UpgradeAsk>;
  readonly parts?: Partial<UpgradeParts>;
  readonly slot?: string;
  readonly type?: string;
};

const answerOf = async (world: UpgradeWorld, { ask, parts, slot = 'Ring 1', type }: More = {}) =>
  createUpgrades({ ...world.parts, ...parts }).slot(
    { ...world.ask, ...ask, slot, type: type ?? null },
    world.upgradeRun,
  );

const valueOf = async (world: UpgradeWorld, more: More = {}): Promise<Upgrades> => {
  const answer = await answerOf(world, more);
  if (!answer.ok) {
    throw new Error(answer.error.message);
  }
  return answer.value;
};

const lookedIn = ({ slots: [slot] }: Upgrades): LookedSlot => {
  if (slot?.kind !== 'looked') {
    throw new Error(`not looked at: ${JSON.stringify(slot)}`);
  }
  return slot;
};

describe('the plan of a slot', () => {
  it('has the worn item as its floor, without its runes and its anoint', async () => {
    const line = (section: string, text: string) =>
      ({ section, text, understood: true, marks: [] }) as const;
    const world = upgradeWorld([
      worn('Ring 1', {
        lines: [
          line('explicit', '+80 to maximum Life'),
          line('rune', '+20 to maximum Life'),
          line('enchant', 'Allocates Paranoia'),
        ],
      }),
    ]);
    const life = { id: 'explicit.stat_3299347043', value: { min: 80 } };
    const total = { id: 'pseudo.pseudo_total_life', value: { min: 80 } };
    world.market.itemFilters.next({
      ...{ ok: true, unmapped: [] },
      stats: [total, life].map((filter) => ({
        ...{ lines: ['+80 to maximum Life'], filters: [filter], roll: 80 },
        ...{ kind: 'explicit', tag: 'explicit' },
      })),
    });

    const { plan } = lookedIn(await valueOf(world));

    expect(world.market.itemFilters.asked()[0]?.mods).toEqual({
      explicit: [['+80 to maximum Life']],
    });
    // 80 at a weight of 0.001.
    expect(plan.floor).toBe(0.08);
  });

  // 19.12.2026: no parser reads a copy with no base, nor a unique with no name; both doors' asks were refused "line not read".
  it('asks the door for the must lines on the base of the slot, and for a worn unique by its name and base', async () => {
    const life = '+60 to maximum Life';
    const line = { section: 'explicit', text: life, understood: true, marks: [] } as const;
    const unique = { rarity: 'UNIQUE', name: 'Earthbound', base: 'Voltaic Staff', lines: [line] };
    const world = upgradeWorld([worn('Weapon 1', { type: 'Staff', ...unique })]);
    const filters = [{ id: 'explicit.stat_3299347043', value: { min: 60 } }];
    const stats = [{ lines: [life], filters, kind: 'explicit', tag: 'explicit' } as const];
    world.market.itemFilters.next({ ok: true, stats, unmapped: [] });
    world.market.itemFilters.next({ ok: true, stats, unmapped: [] });

    await valueOf(world, { slot: 'Weapon 1', ask: { must: [life] } });

    const asked = world.market.itemFilters.asked().map(({ rarity, baseType, name }) => ({
      ...{ rarity, baseType },
      ...(name === undefined ? {} : { name }),
    }));
    expect(asked).toEqual([
      { rarity: 'rare', baseType: 'Voltaic Staff' },
      { rarity: 'unique', baseType: 'Voltaic Staff', name: 'Earthbound' },
    ]);
  });

  it('says when the item names were not read, and asks with PoB own names', async () => {
    const world = upgradeWorld([worn('Ring 1')]);
    world.market.names.next(refusal('other'));

    const { notes } = lookedIn(await valueOf(world));

    expect(notes.namesNotRead).toBe('archive unreachable');
  });

  it('says why there is no floor when the lines were not read', async () => {
    const lines = [{ section: 'explicit', text: 'x', understood: true, marks: [] }] as const;
    const world = upgradeWorld([worn('Ring 1', { lines })]);
    world.market.itemFilters.next(refusal('other'));

    const { plan, notes } = lookedIn(await valueOf(world));

    expect([plan.floor, notes.noFloor]).toEqual([null, 'archive unreachable']);
  });

  it('takes the needs and the attributes from the build with the blank item in the slot', async () => {
    const to = (name: string, value: number) =>
      ({ name, from: { kind: 'infinite' }, to: { kind: 'computed', value } }) as const;
    const moved = [to('Int', 301.7), to('MissingFireResist', 25), to('FireResistTotal', 50)];
    const world = upgradeWorld([worn('Ring 1')], (text) =>
      text.includes('Blank') ? { gain: 0, parts: { moved } } : { gain: 0 },
    );

    const { plan } = lookedIn(await valueOf(world));

    expect(plan.needs).toEqual([{ kind: 'resistance', element: 'fire', min: 19 }]);
    expect(plan.limits).toMatchObject({ kind: 'level-and-attributes', str: 21, dex: 11, int: 301 });
  });

  it('for an empty slot has no floor and measures no blank item', async () => {
    const world = upgradeWorld([]);

    const { plan, worn: item } = lookedIn(await valueOf(world));

    expect([plan.floor, plan.needs, item]).toEqual([null, [], null]);
    expect(world.engine.asked().filter((text) => text.includes('Blank'))).toEqual([]);
  });

  it('names the lines the site does not list, and a weapon whose damage was not asked for', async () => {
    const weapon = {
      ...{ physicalDps: 0, elementalDps: 0, chaosDps: 0 },
      ...{ totalDps: 300, attacksPerSecond: 1, critChance: 5 },
    };
    const world = upgradeWorld([worn('Weapon 1', { type: 'Bow', weapon })]);
    const odd = {
      ...{ id: 'explicit.stat_1', text: 'an odd line', understood: true },
      ...{ value: 1, gain: 1, weight: 1 },
    };
    const { notes } = lookedIn(
      await valueOf(world, {
        slot: 'Weapon 1',
        parts: {
          weightsOf: async (ask) => {
            const answer = await world.parts.weightsOf(ask);
            return answer.ok
              ? { ok: true, value: { ...answer.value, lines: [...answer.value.lines, odd] } }
              : answer;
          },
        },
      }),
    );

    expect(notes).toMatchObject({
      notListed: [{ id: odd.id, text: odd.text }],
    });
  });
});

describe('a build with a Squire', () => {
  const HIS = ['Squire.CombinedDPS', 'Squire.TotalEHP'];
  const weighedBy = ({ ruler }: Upgrades) => ruler.stats.map(({ stat }) => stat);

  it('has a slot of his searched as the same slot of the character, for what he can wear and by his numbers', async () => {
    const world = upgradeWorld([worn('Squire Gloves')], (text) => ({
      gain: text.endsWith('x0') ? 0.5 : 0,
    }));

    const result = await valueOf(world, { slot: 'Squire Gloves' });

    const { plan, looks } = lookedIn(result);
    expect(plan.row).toMatchObject({ slot: 'Squire Gloves', category: 'armour.gloves' });
    expect(plan.limits).toEqual({
      ...{ kind: 'level-and-attributes', level: 67, str: 610, dex: 88, int: 96 },
    });
    const asked = JSON.stringify(world.market.search.asked()[0]?.query);
    expect(asked).toContain('"category":{"option":"armour.gloves"}');
    expect(asked).toContain('"lvl":{"max":67}');
    // The first listing of the site is put on him, and is the best row by his damage.
    const best = looks.rows.find(({ row }) => row.score === 0.5);
    expect(best?.row.changes).toMatchObject([{ kind: 'item', slot: 'Squire Gloves' }]);
    expect([weighedBy(result), result.bySquire]).toEqual([HIS, 'his-slot']);
  });

  it('has a slot of the character weighed by his damage beside the pool of the character, and what the caller names goes first', async () => {
    const world = upgradeWorld([worn('Ring 1'), worn('Squire Gloves')]);

    const chosen = await valueOf(world);
    const named = await valueOf(world, { ask: { by: 'TotalEHP' } });

    expect([weighedBy(chosen), chosen.bySquire]).toEqual([
      ['TotalEHP', 'Squire.CombinedDPS'],
      'his-damage',
    ]);
    expect([weighedBy(named), named.bySquire]).toEqual([['TotalEHP'], null]);
  });

  it('keeps the damage of his weapon as the least of another one, when his hits use it', async () => {
    const weapon = {
      ...{ physicalDps: 300, elementalDps: 0, chaosDps: 0 },
      ...{ totalDps: 300, attacksPerSecond: 1, critChance: 5 },
    };
    const lower = {
      name: 'Squire.TotalDPS',
      from: { kind: 'computed', value: 1000 },
      to: { kind: 'computed', value: 400 },
    } as const;
    const needsWith = async (moved: readonly (typeof lower)[]) => {
      const item = worn('Squire Weapon 1', { type: 'Quarterstaff', weapon });
      const world = upgradeWorld([item], (text) =>
        text.includes('Blank') ? { gain: 0, parts: { moved } } : { gain: 0 },
      );
      return lookedIn(await valueOf(world, { slot: 'Squire Weapon 1' })).plan.needs;
    };

    expect(await needsWith([lower])).toEqual([{ kind: 'weapon-dps', min: 300 }]);
    expect(await needsWith([])).toEqual([]);
  });
});

describe('nothing is searched', () => {
  it('for a budget with no rates', async () => {
    const world = upgradeWorld([]);
    world.market.rates.next(refusal('other'));

    const answer = await answerOf(world, { ask: { cap: DivineSchema.parse(5) } });

    expect(answer).toMatchObject({ ok: false, error: { code: 'no-rates' } });
    expect(world.market.calls().search).toBe(0);
  });

  it('for a must line the site has no filter for', async () => {
    const world = upgradeWorld([]);
    const line = 'Makes tea';
    world.market.itemFilters.next({
      ...{ ok: true, stats: [] },
      unmapped: [{ line, kind: 'explicit', reason: 'no-trade-id' }],
    });

    const answer = await answerOf(world, { ask: { must: [line] } });

    expect(answer).toMatchObject({ ok: false, error: { code: 'line-not-mapped' } });
    expect(answer.ok ? '' : answer.error.message).toContain('"Makes tea"');
    expect(world.market.calls().search).toBe(0);
  });

  // The engine tells the same of no set of his and of the player's: squire.e2e.test.ts.
  it.each([
    ['no set of his own', NO_GEAR_FACTS],
    ['a set of his own with nothing in it', { ...NO_GEAR_FACTS, itemSetId: 2 }],
  ])('for a slot of a Squire with %s, and what to do is said', async (_, squire) => {
    const world = upgradeWorld([worn('Gloves')], undefined, squire);

    const answer = await answerOf(world, { slot: 'Squire Gloves' });

    expect(answer).toEqual({
      ok: false,
      error: {
        code: 'bad-arguments',
        message:
          'Nothing was searched: the build gives the Squire no gear of his own, so nothing of his can be weighed: put an item on him first.',
      },
    });
    expect(world.market.calls().search).toBe(0);
  });

  it('for an empty hand with no type, and the types are named', async () => {
    const answer = await answerOf(upgradeWorld([]), { slot: 'Weapon 2' });

    expect(answer).toMatchObject({ ok: false, error: { code: 'bad-arguments' } });
    expect(answer.ok ? '' : answer.error.hint).toContain('Shield');
  });

  it('when the run ends while the lines are weighed, and it says how many were', async () => {
    const world = upgradeWorld([]);
    const lines = [{ id: 'a', text: 'a', value: 1, gain: 1, understood: true, weight: 1 }];

    const result = await valueOf(world, {
      parts: {
        weightsOf: async () => {
          world.run.abort(new RunEnd('out-of-time'));
          const value = { base: 'Gold Ring', lines, unweighed: [], ids: ['a'], after: 'a' };
          return Promise.resolve({ ok: true, value: { complete: false, ...value } });
        },
      },
    });

    expect(result).toMatchObject({
      ...{ ended: 'out of time', slots: [{ kind: 'not-weighed', weighed: 1 }] },
    });
    expect(world.market.calls().search).toBe(0);
  });
});

describe('a budget', () => {
  it('is held at the rates of the run', async () => {
    const world = upgradeWorld([]);
    const rates = recordedRates('poe2');

    const result = await valueOf(world, { ask: { cap: DivineSchema.parse(5) } });

    expect(result.rates).toEqual(rates);
    expect(result.cap?.divine).toBe(5);
    expect(JSON.stringify(world.market.search.asked()[0]?.query)).toContain('"price":{"max":');
  });
});
