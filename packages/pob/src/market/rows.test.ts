// @layer unit. The answer of `upgrades` over the fake market and the real ranking.
import { DivineSchema } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import type { EquippedItem, ItemLine } from '../engine/protocol.ts';
import type { RowParts } from '../measure/row.ts';
import { RunEnd } from '../runs/runs.ts';
import { START_MS } from './listings/listings.testkit.ts';
import { list } from './price/price.testkit.ts';
import { upgradesData, upgradesRows } from './rows.ts';
import { page, type Worth } from './slot.testkit.ts';
import type { UpgradeAsk, UpgradeParts, Upgrades } from './upgrade-types.ts';
import { createUpgrades } from './upgrades.ts';
import { upgradeWorld, worn, type UpgradeWorld } from './upgrades.testkit.ts';

const HOUR_MS = 3_600_000;
const PARTS = { site: 'https://trade.example', nowMs: START_MS } as const;
const textOf = (answer: Upgrades): string => upgradesRows(answer, PARTS, 'NOT FINISHED').join('\n');
const linesOf = (answer: Upgrades): readonly string[] => textOf(answer).split('\n');

type More = { readonly ask?: Partial<UpgradeAsk>; readonly parts?: Partial<UpgradeParts> };

const ringOf = async (world: UpgradeWorld, { ask, parts }: More = {}): Promise<Upgrades> => {
  const answer = await createUpgrades({ ...world.parts, ...parts }).slot(
    { ...world.ask, ...ask, slot: 'Ring 1', type: null },
    world.upgradeRun,
  );
  if (!answer.ok) {
    throw new Error(answer.error.message);
  }
  return answer.value;
};

const nthOf = (text: string): number => Number(/x(\d+)/u.exec(text)?.[1] ?? Number.NaN);

type Ring = { readonly item?: EquippedItem; readonly total?: number };

/** A world with one page of found rings: the n-th is worth what `worth` says. */
const ringWorld = (
  worth: (nth: number, text: string) => Worth,
  { item = worn('Ring 1'), total = 10 }: Ring = {},
): UpgradeWorld => {
  const world = upgradeWorld([item], (text) =>
    text.includes('Blank') ? { gain: 0 } : worth(nthOf(text), text),
  );
  world.market.search.standing(() => page('ring', { total }));
  return world;
};

const value = (number: number) => ({ kind: 'computed', value: number }) as const;

/** The lines of the part with this title, up to the next empty line. */
const partOf = (answer: Upgrades, title: string): readonly string[] => {
  const lines = linesOf(answer);
  const from = lines.findIndex((line) => line.startsWith(title));
  const rest = from < 0 ? [] : lines.slice(from + 1);
  return rest.slice(0, [...rest, ''].indexOf(''));
};

const CLEAN = 'Better as they read, and they break nothing';

describe('a row that cannot be worn', () => {
  it('stands apart with the missing amount', async () => {
    const wearable = { ok: false, missing: [{ what: 'int', need: 120, have: 90 }] } as const;
    const world = ringWorld((nth) =>
      nth === 0 ? { gain: 0.5, parts: { wearable } } : { gain: nth / 100 },
    );

    const answer = await ringOf(world);

    const apart = partOf(answer, 'Apart, cannot be worn today');
    expect(apart[0]).toContain('score +50%');
    expect(apart.join('\n')).toContain('Intelligence 120 needed, 90 there');
    expect(partOf(answer, CLEAN).join('\n')).not.toContain('+50%');
    expect(linesOf(answer)[0]).toContain('+9% by the score');
  });
});

describe('a row that breaks something', () => {
  it('prints the loss first below every clean row', async () => {
    const what = 'Fire resistance (%), its cap is 75';
    const loss = { breaks: true, kind: 'cap', what, from: value(75), to: value(40) } as const;
    const world = ringWorld((nth) =>
      nth === 0 ? { gain: 0.5, parts: { losses: [loss] } } : { gain: nth / 100 },
    );

    const answer = await ringOf(world, { ask: { top: 10 } });

    const [row] = partOf(answer, 'Better by the score, and they break something');
    expect(row).toMatch(
      /: BREAKS Fire resistance \(%\), its cap is 75 from 75 to 40; score \+50%/u,
    );
    const text = textOf(answer);
    expect(text.indexOf('BREAKS')).toBeGreaterThan(text.lastIndexOf('score +1%;'));
    expect(linesOf(answer)[0]).toContain('breaks nothing');
  });
});

describe('an effect PoB has no model for', () => {
  const effect = 'When you Kill a Rare monster, you gain its Modifiers for 60 seconds';

  it('keeps its row unranked, worn it makes better unproven', async () => {
    const line: ItemLine = { section: 'explicit', text: effect, understood: true, marks: [] };
    const zero = { code: 'no-model', text: 'PoB has no model for it' } as const;
    const world = ringWorld(
      (nth) => (nth === 0 ? { gain: 0, parts: { notRead: [effect], zero } } : { gain: 0.01 }),
      { item: worn('Ring 1', { lines: [line] }) },
    );
    world.market.itemFilters.standing(() => ({ ok: true, stats: [], unmapped: [] }));

    const answer = await ringOf(world);

    const apart = partOf(answer, 'Apart, Path of Building has no model').join('\n');
    expect(apart).toContain('not modelled, no rank');
    expect(apart).toContain(effect);
    expect(linesOf(answer)[1]).toBe(
      `Better is not proven for Ring 1: the worn Old Ring 1, Ring Base does something Path of Building does not count, so its own worth is not in the numbers: ${effect}`,
    );
  });
});

describe('the order', () => {
  it("is the measured one, not the site's", async () => {
    const world = ringWorld((nth) => ({ gain: (nth + 1) / 100 }));

    const answer = await ringOf(world, { ask: { top: 10 } });

    const scores = partOf(answer, CLEAN).flatMap((line) => /score (\+\d+%)/u.exec(line)?.[1] ?? []);
    expect(scores).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `+${String(n)}%`));
  });
});

describe('a whole build', () => {
  it('says three things apart and no percentage of a reference', async () => {
    const world = upgradeWorld(
      [worn('Helmet'), worn('Ring 1'), worn('Ring 2', { use: 'disabled', useCause: 'Kalandra' })],
      (text) => ({ gain: text.startsWith('accessoryring') ? 0.2 : 0 }),
    );

    const answer = await createUpgrades(world.parts).all(world.ask, world.upgradeRun);

    const lines = answer.ok ? linesOf(answer.value) : [];
    const at = lines.findIndex((line) => line.startsWith('Does not function now: '));
    expect(lines[at]).toContain('Old Ring 2, Ring Base in Ring 2 gives nothing: it is disabled');
    expect(lines.slice(at + 1, at + 3)).toEqual([
      'Content it is for: not judged',
      'Distance to the reference: not compared here',
    ]);
    expect(lines.join('\n')).not.toMatch(/% of (?:a|the|its) (?:reference|guide)/iu);
    expect(lines[0]).toContain('+20% by the score');
  });
});

describe('no better row', () => {
  it('says how many of how many and that others are possible', async () => {
    const answer = await ringOf(ringWorld(() => ({ gain: -0.1 }), { total: 10 }));

    const text = textOf(answer);
    expect(text.split('\n')[0]).toBe(
      'Ring 1: none of the 10 measured listings of 10 found is better as it reads.',
    );
    expect(text).toContain(
      'The search looked at the 10 best by weight, a better item outside them is possible',
    );
    expect(text).not.toMatch(/nothing better exists|\bbuy\b/iu);
  });
});

describe('the rates', () => {
  it('are said to be old when they are older than a day', async () => {
    const answer = await ringOf(ringWorld(() => ({ gain: 0 })));
    const atMs = Date.parse(answer.rates?.fetchedAt ?? '');
    const said = (nowMs: number): string | undefined =>
      upgradesRows(answer, { ...PARTS, nowMs }, '').find((line) => line.startsWith('Rates:'));

    expect(said(atMs + 24 * HOUR_MS)).toMatch(/UTC, 24 hours ago$/u);
    expect(said(atMs + 73 * 24 * HOUR_MS)).toMatch(/UTC, 73 days ago\. OLD: more than a day/u);
  });
});

describe('the second column', () => {
  const ANOINT = { kind: 'anoint', text: 'Allocates Paranoia' } as const;
  const RUNE = { kind: 'rune', text: '10% increased Life' } as const;
  const bare: Partial<RowParts> = { leftBehind: [ANOINT, RUNE] } as const;
  const anointed: Partial<RowParts> = { carried: [ANOINT], leftBehind: [RUNE] } as const;
  const isDressed = (text: string): boolean => text.includes('+ anoint + runes');
  const ring = () => worn('Ring 1', { sockets: [{ rune: 'Iron Rune' }] });

  it('adds the worn runes and anoint with their price and moves no row', async () => {
    // As they read the 9th is best. With the worn parts the 8th gains, and more than any other.
    const world = ringWorld(
      (nth, text) => {
        const gain = nth === 9 ? 0.05 : -0.01 * (10 - nth);
        return isDressed(text)
          ? { gain: nth === 8 ? 0.3 : gain, parts: anointed }
          : { gain, parts: bare };
      },
      { item: ring() },
    );
    list(world.market, { 'Liquid Paranoia': 2, 'Iron Rune': 0.5 });
    world.market.names.standing(() => ({
      ok: true,
      names: ['Liquid Paranoia', 'Iron Rune'].map((name) => ({
        ...{ name, refName: name, kind: 'item', bases: [] },
      })),
    }));

    const answer = await ringOf(world, {
      ask: { top: 3 },
      parts: { recipeOf: async () => Promise.resolve({ ok: true, value: ['Paranoia'] }) },
    });

    expect(partOf(answer, CLEAN)[0]).toMatch(/^1\. .*score \+5%/u);
    const only = partOf(answer, 'Better only with the worn runes and anoint').join('\n');
    expect(only).toMatch(/^2\. .*score -2%/u);
    expect(only).toContain('With the worn runes and anoint: score +30%');
    expect(only).toContain(
      'Moved over from the worn item: "Allocates Paranoia". No place for: "Iron Rune"',
    );
    expect(partOf(answer, CLEAN).join('\n')).toContain('Price of the anoint: 2 divine');
    expect(only).toContain('Price of the anoint as in row 1');
    expect(textOf(answer)).not.toContain('Price of Iron Rune');
    expect(partOf(answer, 'Not better, the nearest')[0]).toMatch(/^3\. .*score -3%/u);
  });

  // PoB adds equal runes up: the line of three stands in `leftBehind` whole when two of them went over.
  it('tells and prices two of three equal runes when two went over', async () => {
    const [two, three] = ['+38% to Cold Resistance', '+57% to Cold Resistance'];
    const runes = Array.from({ length: 3 }, () => ({ rune: 'Glacial Rune' }));
    const left = { leftBehind: [{ kind: 'rune', text: three }] } as const;
    const went = { carried: runes.slice(1).map(({ rune }) => ({ kind: 'rune', text: rune })) };
    const world = ringWorld(
      (_, text) =>
        isDressed(text) ? { gain: 0.1, parts: { ...left, ...went } } : { gain: 0.01, parts: left },
      { item: worn('Ring 1', { sockets: runes }) },
    );

    const text = textOf(await ringOf(world, { ask: { top: 1 } }));

    expect(text).toContain(
      'Moved over from the worn item: "2 of 3 Glacial Rune". No place for: "1 of 3 Glacial Rune"',
    );
    expect(text).toContain('Price of Glacial Rune, each of 2: ');
    expect(text).not.toContain(two);
  });

  it('asks for the worn runes where the listing lacks no line of them', async () => {
    const carried = { carried: [{ kind: 'rune', text: 'Iron Rune' }] } as const;
    const world = ringWorld(
      (_, text) => (isDressed(text) ? { gain: 0.1, parts: carried } : { gain: 0.01 }),
      { item: ring() },
    );

    const text = textOf(await ringOf(world, { ask: { top: 1 } }));

    expect(text).toContain('Moved over from the worn item: "Iron Rune"');
  });

  it('says the price of an anoint is unknown where the tree names no recipe', async () => {
    const world = ringWorld(
      (_, text) =>
        isDressed(text)
          ? { gain: 0.1, parts: { carried: [ANOINT, { kind: 'rune', text: 'Iron Rune' }] } }
          : { gain: 0.01, parts: bare },
      { item: ring() },
    );

    const answer = await ringOf(world, { ask: { top: 1 } });

    const text = textOf(answer);
    expect(text).toContain('price of the anoint unknown: the active tree names no recipe');
    expect(text).toContain('Price of Iron Rune: ');
  });

  it('is told as not measured when the run ended first, and the rows keep their handles', async () => {
    const world = ringWorld(() => ({ gain: 0.01, parts: bare }), { item: ring() });

    const answer = await ringOf(world, {
      ask: { top: 1 },
      parts: {
        uniqueList: async () => {
          world.run.abort(new RunEnd('cancelled'));
          return Promise.resolve({ ok: true, value: [] });
        },
      },
    });

    const [first, second] = linesOf(answer);
    expect(first).toMatch(/handle L[0-9a-f]{10}/u);
    expect(second).toContain('Cut short, ');
    expect(textOf(answer)).toContain('With the worn runes and anoint: not measured, ');
  });
});

describe('a number of the weights', () => {
  it('stands nowhere in the answer', async () => {
    const section = { section: 'explicit', text: 'x', understood: true, marks: [] } as const;
    const world = ringWorld((nth) => ({ gain: nth / 100 }), {
      item: worn('Ring 1', { lines: [section] }),
    });
    const line = {
      ...{ id: 'explicit.stat_3299347043', text: 'a line', understood: true },
      ...{ value: 71.625, gain: 0.0617283, weight: 0.000862 },
    };
    world.market.itemFilters.standing(() => ({
      ...{ ok: true, unmapped: [] },
      stats: [
        {
          ...{ lines: ['x'], roll: 913.5, kind: 'explicit', tag: 'explicit' },
          filters: [{ id: line.id, value: { min: 913.5 } }],
        },
      ],
    }));

    const answer = await ringOf(world, {
      parts: {
        weightsOf: async () =>
          Promise.resolve({
            ok: true,
            value: {
              ...{ complete: true, base: 'Gold Ring', lines: [line], unweighed: [] },
              ids: [line.id],
            },
          }),
      },
    });

    const [slot] = answer.slots;
    const floor = slot?.kind === 'looked' ? slot.plan.floor : null;
    expect(floor).toBeCloseTo(0.787, 3);
    const said = textOf(answer) + JSON.stringify(upgradesData(answer, PARTS));
    const numbers = ['71.625', '0.0617', '6.17', '0.000862', '0.0862', '913.5', '0.787', '78.7'];
    expect(numbers.filter((number) => said.includes(number))).toEqual([]);
  });
});

describe('the head', () => {
  it('names the limits, the budget, the counts, the rates, the league, the spend and the links', async () => {
    const world = ringWorld(() => ({ gain: 0.01 }));
    world.market.search.standing(() => page('ring', { divine: 3 }));

    const answer = await ringOf(world, { ask: { cap: DivineSchema.parse(5) } });

    const head = partOf(answer, 'How it was searched:').join('\n');
    expect(head).toContain('instant buyout only, league Forbidden Rites; at most 5 divine');
    expect(head).toMatch(/needs at most level \d+, Strength 21, Dexterity 11, Intelligence \d+/u);
    expect(head).toContain('Listings: found 30, fetched 10, measured 10, above the budget 0');
    expect(head).toContain('1 divine is 761.1 exalted or 10.67 chaos, by poe.ninja');
    expect(head).toMatch(/Spent on the trade site: \d search(?:es)? and \d fetch(?:es)?/u);
    expect(head).toContain(
      'Link of the search by the biggest weight: https://trade.example/trade2/search/poe2/Forbidden%20Rites/ring, searched just now',
    );
  });

  it('says the higher floor with what it found, and that better ones can be missing where the site did not count them', async () => {
    const world = ringWorld(() => ({ gain: 0.01 }));
    world.market.search.next(
      page('q1', { total: 2000, sums: [0.5] }),
      page('q2', { total: 2000, sums: [0.68] }),
      page('q3', { total: 600 }),
    );
    const sorted = textOf(await ringOf(world));
    const clippedOne = await ringOf(ringWorld(() => ({ gain: 0.01 }), { total: 2000 }));
    const clipped = textOf(clippedOne);

    expect(sorted).toContain('with a sum of 0.68 at the least: 600 found');
    expect(sorted).not.toContain('better ones can be missing');
    expect(clipped).toContain(
      'The site counts no further than 2,000, and what it showed is not the best of all it has: better ones can be missing. `search` takes',
    );
    expect(upgradesData(clippedOne, PARTS)).toMatchObject({
      slots: [{ counted_to_the_end: false }],
    });
  });

  it('never calls the budget in the way of a search above a raised floor', async () => {
    const answer = await ringOf(ringWorld(() => ({ gain: 0.01 })));
    const loosened = [
      { filter: 'cap', aboveRaisedFloor: true, withIt: 8, withoutIt: 8000 },
      { filter: 'needs', aboveRaisedFloor: false, withIt: 3, withoutIt: 40 },
    ] as const;

    const text = textOf({
      ...answer,
      slots: answer.slots.map((slot) =>
        slot.kind === 'looked' ? { ...slot, looks: { ...slot.looks, loosened } } : slot,
      ),
    });

    expect(text).toContain(
      'Above the raised floor the site found 8. The same search without the budget finds 8,000',
    );
    expect(text).toContain(
      'In the way was what the slot must keep: with it the site found 3, without it 40',
    );
    expect(text).not.toContain('In the way was the budget');
  });
});
