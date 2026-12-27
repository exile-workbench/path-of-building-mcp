// @layer unit. `upgrades` for a whole build over the fake market: which slots, in which order, how deep, and both lists.
import type { AgentItemFiltersAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { RunEnd } from '../runs/runs.ts';
import { buildLists } from './gains.ts';
import { refusal } from './market.testkit.ts';
import { page } from './slot.testkit.ts';
import type { LookedSlot, Upgrades } from './upgrade-types.ts';
import { createUpgrades } from './upgrades.ts';
import {
  isByPrice,
  searchedFor,
  thirtyEach,
  upgradeWorld,
  worn,
  type UpgradeWorld,
} from './upgrades.testkit.ts';

const ARMOUR = ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Belt'] as const;

const items = () => [
  worn('Weapon 1', { type: 'Wand', base: 'Attuned Wand' }),
  ...[...ARMOUR, 'Ring 1', 'Ring 2'].map((slot) => worn(slot)),
  worn('Jewel 100', { type: 'Jewel', base: 'Ruby' }),
  worn('Jewel 200', { type: 'Jewel', base: 'Ruby' }),
];

/** What an item gains, by how its text begins. The boots gain nearly nothing, the others nothing. */
const GAINS = {
  ...{ weaponwand: 0.3, accessoryring: 0.2, jewel: 0.1, accessorybelt: 0.05 },
  ...{ armourboots: 0.004, 'empty Ring 1': -0.2, 'empty Ring 2': -0.1 },
  ...{ 'empty Jewel 100': -0.01, 'empty Jewel 200': -0.02 },
} as const;
const worth = (text: string) => ({
  gain: Object.entries(GAINS).find(([start]) => text.startsWith(start))?.[1] ?? 0,
});

const whole = async (
  world: UpgradeWorld,
  parts: Partial<UpgradeWorld['parts']> = {},
  ask: Partial<UpgradeWorld['ask']> = {},
): Promise<Upgrades> => {
  const upgrades = createUpgrades({ ...world.parts, ...parts });
  const answer = await upgrades.all({ ...world.ask, ...ask }, world.upgradeRun);
  if (!answer.ok) {
    throw new Error(answer.error.message);
  }
  return answer.value;
};

const callsOf = ({ market }: UpgradeWorld): readonly string[] =>
  market.search
    .asked()
    .map(
      (ask) =>
        `${searchedFor(ask)} ${isByPrice(ask) ? 'price' : 'sum'} at ${String(ask.offset ?? 0)}`,
    );

const lookedOf = ({ slots }: Upgrades): readonly LookedSlot[] =>
  slots.flatMap((slot) => (slot.kind === 'looked' ? [slot] : []));

const slotsIn = (rows: readonly { readonly slot: string }[]): readonly string[] => [
  ...new Set(rows.map(({ slot }) => slot)),
];

describe('a whole build', () => {
  it('looks at every slot once, goes deeper for three and gives both lists', async () => {
    const world = upgradeWorld(items(), worth);

    const result = await whole(world);

    const first = [
      ...['weapon.wand', 'armour.helmet', 'armour.chest', 'armour.gloves', 'armour.boots'],
      ...['accessory.amulet', 'accessory.belt', 'accessory.ring', 'jewel'],
    ];
    expect(callsOf(world)).toEqual([
      ...first.map((category) => `${category} sum at 0`),
      ...['weapon.wand sum at 10', 'weapon.wand price at 0'],
      ...['accessory.ring sum at 10', 'accessory.ring price at 0'],
      ...['jewel sum at 10', 'jewel price at 0'],
    ]);
    // Of the rings and the jewels, taking these two off costs the score least.
    const looked = ['Weapon 1', ...ARMOUR, 'Ring 2', 'Jewel 100'];
    expect(lookedOf(result).map(({ slot }) => slot)).toEqual(looked);
    expect(result.spend).toEqual({ searches: 12, fetches: 15 });

    const { byGain, byDivine, small } = buildLists(lookedOf(result), 200);
    expect(slotsIn(byGain)).toEqual(['Weapon 1', 'Ring 2', 'Jewel 100', 'Belt', 'Boots']);
    expect(slotsIn(byDivine)).toEqual(['Weapon 1', 'Ring 2', 'Jewel 100', 'Belt']);
    expect(small).toBe(10);
  });

  it('names what it does not search, each with the reason', async () => {
    const result = await whole(upgradeWorld(items(), worth));

    const skipped = result.slots.flatMap((slot) =>
      slot.kind === 'skipped' ? [[slot.slot, slot.why]] : [],
    );
    const empty = 'it is empty: ask for it by its name with a `type`';
    expect(skipped).toEqual([
      ['Weapon 2', empty],
      ['Weapon 1 Swap', empty],
      ['Weapon 2 Swap', empty],
      ['Ring 1', 'taking it off costs more than Ring 2, and one of a kind is searched'],
      ['Jewel 200', 'taking it off costs more than Jewel 100, and one of a kind is searched'],
    ]);
  });

  it('leaves out the weapons of the set that is not in use, and says so', async () => {
    const idle = worn('Weapon 1', { type: 'Wand', use: 'other-weapon-set' });
    const world = upgradeWorld([idle, worn('Weapon 1 Swap', { type: 'Wand' })], worth);

    const { slots } = await whole(world);

    expect(slots.filter(({ slot }) => slot.startsWith('Weapon 1'))).toMatchObject([
      { slot: 'Weapon 1 Swap', kind: 'looked' },
      {
        ...{ slot: 'Weapon 1', kind: 'skipped' },
        why: 'it is on the weapon set that is not in use, so the score counts nothing it does',
      },
    ]);
  });

  it('searches the weapons of both sets when the score goes by the sum that counts both', async () => {
    const idle = worn('Weapon 1', { type: 'Wand', use: 'other-weapon-set' });
    const world = upgradeWorld([idle, worn('Weapon 1 Swap', { type: 'Wand' })], worth);
    const by = [
      { stat: 'CombinedDPS', weight: 1 },
      { stat: 'FullDPS', weight: 1 },
    ];

    const { slots } = await whole(world, {}, { by });

    expect(slots.filter(({ slot }) => slot.startsWith('Weapon 1'))).toMatchObject([
      { slot: 'Weapon 1', kind: 'looked' },
      { slot: 'Weapon 1 Swap', kind: 'looked' },
    ]);
  });

  it('leaves what the Squire wears to a question of its own, and says so', async () => {
    const world = upgradeWorld([worn('Helmet'), worn('Squire Helmet')], worth);

    const { slots } = await whole(world);

    const helmets = slots.filter(({ slot }) => slot.endsWith('Helmet'));
    expect(helmets).toMatchObject([
      { slot: 'Helmet', kind: 'looked' },
      {
        slot: 'Squire Helmet',
        kind: 'skipped',
        why: 'the Squire wears it: ask for it by its name',
      },
    ]);
  });

  it('looks for a ring in the empty place, and takes none off to see what it costs', async () => {
    const world = upgradeWorld([worn('Ring 1')], worth);

    const result = await whole(world);

    const ring = lookedOf(result).find(({ slot }) => slot.startsWith('Ring'));
    expect([ring?.slot, ring?.worn]).toEqual(['Ring 2', null]);
    expect(world.engine.asked().filter((text) => text.startsWith('empty'))).toEqual([]);
  });

  it('loosens the needs of a slot that found fewer than 10 after it went deeper', async () => {
    // Without the gloves the build would miss 30 of lightning resistance more than today.
    const lightning = (to: number) =>
      ({
        name: 'LightningResistTotal',
        from: { kind: 'infinite' },
        to: { kind: 'computed', value: to },
      }) as const;
    const world = upgradeWorld(items(), (text) =>
      text.includes('Gloves Base') ? { gain: 0, parts: { moved: [lightning(0)] } } : worth(text),
    );
    world.market.search.standing((ask) =>
      searchedFor(ask) === 'armour.gloves' ? page('few', { total: 3 }) : thirtyEach(ask),
    );

    const result = await whole(world);

    expect(callsOf(world).at(-1)).toBe('armour.gloves sum at 0');
    const gloves = lookedOf(result).find(({ slot }) => slot === 'Gloves');
    expect(gloves?.plan.needs).toMatchObject([{ kind: 'resistance', element: 'lightning' }]);
    expect(gloves?.looks.loosened).toEqual([
      { filter: 'needs', aboveRaisedFloor: false, withIt: 3, withoutIt: 3 },
    ]);
  });

  it('measures the uniques after the last search', async () => {
    const world = upgradeWorld(items(), worth);
    const listed: (readonly [string, number])[] = [];

    await whole(world, {
      uniqueList: async (_, slot) => {
        listed.push([slot, world.market.calls().search]);
        return Promise.resolve({ ok: true, value: [] });
      },
    });

    expect(listed).toHaveLength(9);
    expect(new Set(listed.map(([, searches]) => searches))).toEqual(new Set([15]));
  });

  it('raises the floor of the three with the biggest gain where the site did not count to its end', async () => {
    const swaps = ['Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap'].map((slot) =>
      worn(slot, { type: 'Sceptre', base: 'Rattling Sceptre' }),
    );
    const world = upgradeWorld([...items(), ...swaps], worth);
    let nth = 0;
    world.market.search.standing((ask) => {
      nth += 1;
      return page(`${thirtyEach(ask).queryId}n${String(nth)}`, { total: 2000, sums: [nth] });
    });

    const result = await whole(world);

    const raised = lookedOf(result).filter(({ looks }) => looks.raisedFloor !== null);
    expect(raised).toHaveLength(3);
    expect(lookedOf(result).every(({ looks }) => looks.countedOut)).toBe(true);
    // One raise a slot, so each of the three has its search by the lowest price, and a search is left for the later steps.
    expect(callsOf(world).filter((call) => call.includes('price at 0'))).toHaveLength(3);
    expect(result.spend).toEqual({ searches: 18, fetches: 18 });
    expect(lookedOf(result).flatMap(({ looks }) => looks.leftOut)).toEqual([]);
  });

  it('reads page 2 after all where the raise finds nothing new, inside the limits with every slot in use', async () => {
    const swaps = ['Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap'].map((slot) =>
      worn(slot, { type: 'Sceptre', base: 'Rattling Sceptre' }),
    );
    const world = upgradeWorld([...items(), ...swaps], worth);
    world.market.search.standing((ask) => {
      const { queryId } = thirtyEach(ask);
      const { offset = 0 } = ask;
      const isRaised = JSON.stringify(ask.query).includes('"min":0.5');
      return page(queryId, { total: isRaised ? 10 : 2000, offset, sums: [0.5] });
    });

    const result = await whole(world);

    const raised = lookedOf(result).filter(({ looks }) => looks.raisedFloor !== null);
    expect(raised.map(({ looks }) => looks.rows.length)).toEqual([30, 30, 30]);
    expect(lookedOf(result).flatMap(({ looks }) => looks.leftOut)).toEqual([]);
    expect(result.spend).toEqual({ searches: 18, fetches: 21 });
  });

  it('with every weapon slot in use stays inside 19 searches and 23 fetches', async () => {
    const swaps = ['Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap'].map((slot) =>
      worn(slot, { type: 'Sceptre', base: 'Rattling Sceptre' }),
    );
    const world = upgradeWorld([...items(), ...swaps], worth);

    const { spend } = await whole(world);

    expect(spend).toEqual({ searches: 15, fetches: 18 });
  });
});

// Each slot reads the must lines on its own base, and one that cannot refuses that slot.
describe('a whole build with a must line', () => {
  const life = '+60 to maximum Life';
  const filters = [{ id: 'explicit.stat_3299347043', value: { min: 60 } }];
  const mapped: AgentItemFiltersAnswer = {
    ok: true,
    stats: [{ lines: [life], kind: 'explicit', tag: 'explicit', filters }],
    unmapped: [],
  };
  const unmapped: AgentItemFiltersAnswer = {
    ...{ ok: true, stats: [] },
    unmapped: [{ line: life, kind: 'explicit', reason: 'no-trade-id' }],
  };

  it('refuses only the slot whose base does not read it; the others are searched', async () => {
    const world = upgradeWorld(items(), worth);
    world.market.itemFilters.standing((ask) =>
      ask.baseType === 'Helmet Base' ? unmapped : mapped,
    );

    const result = await whole(world, {}, { must: [life] });

    const helmet = result.slots.find(({ slot }) => slot === 'Helmet');
    expect(helmet).toMatchObject({ kind: 'refused', refusal: { code: 'line-not-mapped' } });
    expect(callsOf(world).some((call) => call.startsWith('armour.helmet'))).toBe(false);
    expect(lookedOf(result).map(({ slot }) => slot)).toEqual(
      ['Weapon 1', ...ARMOUR, 'Ring 2', 'Jewel 100'].filter((slot) => slot !== 'Helmet'),
    );
  });

  it('refuses the command once when every slot refuses it the same way, and searches nothing', async () => {
    const world = upgradeWorld(items(), worth);
    world.market.itemFilters.standing(() => unmapped);

    const answer = await createUpgrades(world.parts).all(
      { ...world.ask, must: [life] },
      world.upgradeRun,
    );

    expect(answer).toMatchObject({ ok: false, error: { code: 'line-not-mapped' } });
    expect(answer.ok ? '' : answer.error.message).toContain(`"${life}"`);
    expect(world.market.calls().search).toBe(0);
  });
});

describe('a whole build whose run ends', () => {
  it('answers the slots it has and names the others once', async () => {
    const world = upgradeWorld(items(), worth);
    world.market.search.standing((ask) => {
      if (world.market.calls().search === 3) {
        world.run.abort(new RunEnd('out-of-time'));
      }
      return thirtyEach(ask);
    });

    const result = await whole(world);

    expect(result).toMatchObject({ ended: 'out of time', done: true });
    const bySlot = result.slots.map((slot) => [
      slot.slot,
      slot.kind === 'looked' ? slot.looks.rows.length : slot.kind,
    ]);
    expect(bySlot.slice(0, 5)).toEqual([
      ['Weapon 1', 10],
      ['Helmet', 10],
      ['Body Armour', 0],
      ['Gloves', 'skipped'],
      ['Boots', 'skipped'],
    ]);
    expect(result.slots[3]).toMatchObject({ why: 'the run ended before it, out of time' });
  });

  it('by a long wait of the bank keeps its rows and names the wait at each slot', async () => {
    const world = upgradeWorld(items(), worth);
    const long = refusal('bank', { retryAfterS: 120 });
    world.market.search.next(page('weaponwandsum'), long);

    const [first, ...others] = lookedOf(await whole(world));

    expect(first?.looks.rows).toHaveLength(10);
    const why = { kind: 'refused', refusal: long } as const;
    expect(others.map(({ looks }) => looks.leftOut[0]?.why)).toEqual(others.map(() => why));
    expect(world.market.calls().search).toBe(2);
  });

  it('told what was ready while it went on', async () => {
    const world = upgradeWorld(items(), worth);

    await whole(world);

    expect(world.told.length).toBeGreaterThan(9);
    expect(world.told.every(({ done }) => !done)).toBe(true);
    expect(world.steps).toContain('searching Ring 2 deeper');
  });
});
