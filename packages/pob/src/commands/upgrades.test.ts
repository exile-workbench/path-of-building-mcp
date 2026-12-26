// @layer unit. The command `upgrades`: its arguments, the place of the guide's item, and a market that let nothing through.
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createGuide, type GuideRows } from '../measure/guide.ts';
import { refusal } from '../market/market.testkit.ts';
import { inCommonOf } from './in-common.ts';
import { marketCommands } from './upgrades.testkit.ts';
import { LOGIN_HINT } from './market-run.ts';
import { upgradesCommand } from './upgrades.ts';

const DataSchema = z.object({
  rows: z.array(z.object({ title: z.string(), row: z.object({ name: z.string() }) })),
  slots: z.array(z.object({ counts: z.unknown() })),
});

/** `upgrades` for Ring 1 of a build whose guide is `rows`. */
const guided = async (rows: GuideRows, more: object = {}) => {
  const t = marketCommands();
  const guide = createGuide();
  guide.registerGuide(rows);
  const call = { ...inCommonOf(t.deps), guide, signal: new AbortController().signal };
  const args = { build_id: await t.load(), slot: 'Ring 1', ...more };
  const answer = PobRunAnswerSchema.parse(await upgradesCommand.run(args, call));
  const searches = t.market.market.calls().search;
  return answer.ok
    ? { text: answer.text, data: DataSchema.parse(answer.data), searches }
    : { text: `${answer.code}: ${answer.message}`, data: null, searches };
};

const firstLine = (text: string): string => text.split('\n')[0] ?? '';

const nothing: GuideRows = async () =>
  Promise.resolve({ ok: false, error: 'the guide names no ring' });
const ring: GuideRows = async (_, slot) =>
  Promise.resolve({
    ok: true,
    value: [
      {
        ...{ name: 'guide', marks: [] },
        changes: [{ kind: 'item', slot, text: 'Rarity: RARE\nDoom Loop\nGold Ring', carry: [] }],
      },
    ],
  });

describe('the guide', () => {
  it('has its place, changes no count and is skipped only with a reason', async () => {
    const [missing, there, skipped, empty] = await Promise.all([
      guided(nothing),
      guided(ring),
      guided(ring, { skip_guide: 'he\nplays another build' }),
      guided(ring, { skip_guide: '  ' }),
    ]);

    expect(firstLine(missing.text)).toBe("The guide's row is missing: the guide names no ring");
    const place = there.text.indexOf("The guide's item, outside the order and the counts:");
    expect(place).toBeGreaterThan(0);
    expect(place).toBeLessThan(there.text.indexOf('Better as they read'));
    expect(there.data?.rows.length).toBeGreaterThan(0);
    expect(there.data).toEqual(missing.data);
    expect(firstLine(skipped.text)).toBe(
      "The guide's item was left out by the caller: he plays another build",
    );
    expect(skipped.text).not.toContain("The guide's item, outside");
    expect(empty).toMatchObject({
      text: 'bad-arguments: `skip_guide` is empty: it takes the reason in words. Nothing was measured.',
      searches: 0,
    });
  });
});

describe('upgrades', () => {
  it('names the best listing with its handle, and says what its numbers stand on', async () => {
    const t = marketCommands();
    const text = await t.text('upgrades', { build_id: await t.load(), slot: 'Ring 1' });

    expect(text).toMatch(/Ring 1: the best measured listing is .*\+\d.*, handle L[0-9a-f]{10}/u);
    expect(text).toContain('no budget was given');
    expect(text).toContain('What these numbers stand on:');
  });

  it('says which items the must lines leave out, in the argument and in the head, and nothing of it without them', async () => {
    const t = marketCommands();
    const line = '+10 to maximum Life';
    t.market.market.itemFilters.standing(() => ({
      ...{ ok: true, unmapped: [] },
      stats: [
        {
          ...{ lines: [line], roll: 10, kind: 'explicit', tag: 'explicit' },
          filters: [{ id: 'explicit.stat_3299347043', value: { min: 10 } }],
        },
      ],
    }));
    const id = await t.load();
    const told = async (more: object) =>
      t.text('upgrades', { build_id: id, slot: 'Ring 1', ...more });
    const leftOut =
      'asked for by the id of its explicit line where the trade site has one, so an item that has it only by an implicit or a rune is not found';

    expect(await told({ must: [line] })).toContain(`every item has "${line}", ${leftOut}`);
    expect(await told({})).not.toContain('by an implicit or a rune');
    expect(JSON.stringify(upgradesCommand.listed.args)).toContain(leftOut);
  });

  it('takes exactly one of `slot` and `all`', async () => {
    const t = marketCommands();
    const id = await t.load();
    const refused = [{}, { slot: 'Ring 1', all: true }].map(async (more) =>
      t.text('upgrades', { build_id: id, ...more }),
    );

    expect(await Promise.all(refused)).toEqual([
      expect.stringMatching(/^bad-arguments: .*exactly one of `slot` and `all`/u),
      expect.stringMatching(/^bad-arguments: .*exactly one of `slot` and `all`/u),
    ]);
    expect(t.market.market.calls().search).toBe(0);
  });

  it('says the trade site wants a login when it refused for that', async () => {
    const t = marketCommands();
    const text = 'GGG refused: Query is too complex.\nLogging in will increase this limit..';
    t.market.market.search.standing(() => ({ ...refusal('ggg'), text }));

    const answer = await t.text('upgrades', { build_id: await t.load(), slot: 'Ring 1' });

    expect(answer).toBe(`market-refused: Nothing was searched: ${text}.\nhint: ${LOGIN_HINT}`);
  });

  it('refuses with the wait when the market let no search through', async () => {
    const t = marketCommands();
    t.market.market.search.standing(() => refusal('bank', { retryAfterS: 120 }));

    expect(await t.text('upgrades', { build_id: await t.load(), slot: 'Ring 1' })).toBe(
      'market-refused: Nothing was searched: the bank says wait 120 seconds.\nhint: ask again in 120 s',
    );
  });
});
