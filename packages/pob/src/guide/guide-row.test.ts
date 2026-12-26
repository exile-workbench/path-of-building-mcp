// @layer unit. S43 R42, R43, AC33, AC34, AC63: the guide's items of a slot, from the line's own file through S41's `registerGuide` into the real `measure`.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import { measure as ask } from '../commands/ask-engine.ts';
import { notesWith } from '../compare/compare.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { playedLines, type Lines } from '../lines/lines.testkit.ts';
import { createGuide, guideLines } from '../measure/guide.ts';
import { createMeasure } from '../measure/measure.ts';
import { nothingTold } from '../measure/measure.testkit.ts';
import { countsOf } from '../measure/order.ts';
import { createGuideRows } from './guide-row.ts';

const worn = (slot: string, name: string) =>
  equippedItem({ slot, name, base: 'Base', text: `text of ${name}` });
const items = [
  ...[worn('Ring 1', 'Left'), worn('Ring 2', 'Right'), worn('Charm 1', 'Stone')],
  ...[worn('Jewel 11', 'Near'), worn('Jewel 22', 'Far'), worn('Belt', 'Strap')],
  ...[worn('Flask 1', 'Life'), worn('Flask 2', 'Mana'), worn('Weapon 1', 'Bow')],
] as const;

const withGuide = async (
  facts: Partial<BuildFacts> = { items },
  game: 'poe1' | 'poe2' = 'poe2',
) => {
  const t = playedLines();
  const his = await t.add('his', 'import', { game });
  const guide = await t.add('guide', 'code', { facts, game });
  const { id, label, xml } = guide.build;
  const line = (await t.lines.lineOf(his.build.id)) ?? '';
  await t.lines.setGuide(line, { id, label, xml, stage: 'Endgame' });
  return { t, his: his.build, guide: guide.build, line };
};

const rowsOf = (t: Lines) =>
  createGuideRows({
    lines: t.lines,
    factsOf: async (build) => {
      const read = await ask(build, [], t.call);
      return read.ok ? { ok: true, value: read.value.facts } : read;
    },
  });

const textsIn = async (game: 'poe1' | 'poe2', slot: string): Promise<readonly string[]> => {
  const { t, his } = await withGuide({ items }, game);
  const rows = await rowsOf(t)(his, slot);
  return rows.ok
    ? rows.value.flatMap((row) =>
        'changes' in row
          ? row.changes.map((change) =>
              change.kind === 'item' ? `${change.text} in ${change.slot}` : change.kind,
            )
          : [],
      )
    : [rows.error];
};

const STATE = corpusState('p2-flameblast');
/** An engine that takes every item but the ones named 'Right'. */
const measure = createMeasure({
  ask: async (_, { changes }) => {
    const [change] = changes;
    return Promise.resolve(
      change?.kind === 'item' && change.text.endsWith('Right')
        ? { ok: true, value: { refused: { code: 'does-not-fit', message: 'it does not fit' } } }
        : { ok: true, value: { base: STATE, after: STATE, notes: notesWith() } },
    );
  },
  differing: () => [],
  prepare: (_, changes) => ({ changes, assumed: [] }),
  describe: nothingTold,
});

const answerOf = async (
  t: Lines,
  build: { readonly id: string; readonly game: 'poe1' | 'poe2' },
  skip?: string,
) => {
  const guide = createGuide();
  guide.registerGuide(rowsOf(t));
  const slots = ['Ring 1'];
  const plan = await guide.planOf({ build, slots, ...(skip === undefined ? {} : { skip }) });
  if (!plan.ok) {
    return { refusal: plan.error, first: [], names: [], counts: null };
  }
  const offered = ['mine', 'yours'].map((name) => ({ name, changes: [], marks: [] }));
  const list = await measure({
    ...{ build: { ...build, xml: '<PathOfBuilding2/>' }, options: [], candidates: offered },
    ...{ guide: plan.value.candidates, signal: new AbortController().signal },
  });
  if (!list.ok) {
    throw new Error(list.error.message);
  }
  return {
    refusal: null,
    first: guideLines(plan.value, list.value.guide),
    names: list.value.guide.map(({ name, marks }) => [name, ...marks].join(': ')),
    counts: countsOf(list.value.rows, 2),
  };
};

describe("the guide's row", () => {
  it('stands beside the candidates and outside the counts, every one of its kind', async () => {
    const { t, his, line } = await withGuide();
    const beside = await answerOf(t, his);
    expect(beside.names).toEqual([
      'guide: Left, Base',
      'guide: Right, Base, in Ring 2 of the guide',
    ]);
    expect(beside.first).toEqual(["The guide's item was not measured: it does not fit"]);
    expect(beside.counts).toMatchObject({ offered: 2, measured: 2 });

    await t.lines.clearGuide(line);
    const alone = await answerOf(t, his);
    expect(alone.counts).toEqual(beside.counts);
    expect(alone).toMatchObject({
      names: [],
      first: ["The guide's row is missing: no guide is set for this build, `guide` sets one"],
    });
  });

  it('has every item of a kind with several places, and else the one of the slot', async () => {
    const jewels = ['text of Near in Jewel 33', 'text of Far in Jewel 33'];
    expect(await textsIn('poe2', 'Jewel 33')).toEqual(jewels);
    expect(await textsIn('poe2', 'Charm 2')).toEqual(['text of Stone in Charm 2']);
    expect(await textsIn('poe2', 'Belt')).toEqual(['text of Strap in Belt']);
    expect(await textsIn('poe2', 'Weapon 2')).toEqual([
      'the guide has nothing in Weapon 2 at stage Endgame',
    ]);
    // A mana flask fits no slot of a life flask in PoE2.
    expect(await textsIn('poe2', 'Flask 2')).toEqual(['text of Mana in Flask 2']);
    expect(await textsIn('poe1', 'Flask 2')).toHaveLength(2);
  });

  it('says why when the file of the line or the guide itself cannot be read', async () => {
    const { t, his, line } = await withGuide();
    const broken: Lines['lines'] = {
      ...t.lines,
      lineOf: t.lines.lineOf,
      guide: async () => Promise.resolve({ kind: 'broken', file: `${line}.json`, reason: 'cut' }),
    };
    expect(await rowsOf({ ...t, lines: broken })(his, 'Belt')).toEqual({
      ok: false,
      error: `whether a guide is set is not known, the file ${line}.json of the build's line gives none: cut`,
    });
    let calls = 0;
    const dead = createGuideRows({
      lines: t.lines,
      factsOf: async () => {
        calls += 1;
        return Promise.resolve({ ok: false, error: { code: 'busy', message: 'four runs' } });
      },
    });
    const refused = await dead(his, 'Belt');
    expect(refused.ok ? '' : refused.error).toMatch(/^the guide b.* was not read: four runs$/u);
    // A failure is not kept: the next call asks again.
    await dead(his, 'Belt');
    expect(calls).toBe(2);
  });
});

describe('skip_guide', () => {
  it('leaves the row out with its reason and refuses an empty one', async () => {
    const { t, his } = await withGuide();
    expect(await answerOf(t, his, 'he wants his own ring')).toMatchObject({
      first: ["The guide's item was left out by the caller: he wants his own ring"],
      names: [],
    });
    for (const empty of ['', ' \n']) {
      expect(await answerOf(t, his, empty)).toMatchObject({ refusal: { code: 'bad-arguments' } });
    }
  });
});

describe('a guide whose build is gone', () => {
  it('is still measured', async () => {
    const { t, his, guide } = await withGuide();
    await t.disk.files.removeFile(`C:\\data\\pob\\builds\\${guide.id}.json`);
    const read = t.measured.length;
    const rows = rowsOf(t);
    const [ring, belt] = await Promise.all([rows(his, 'Ring 2'), rows(his, 'Belt')]);
    expect(ring.ok ? ring.value : []).toHaveLength(2);
    expect(belt.ok ? belt.value : []).toHaveLength(1);
    // One read of the guide serves both slots.
    expect(t.measured.slice(read)).toEqual([guide.xml]);
  });
});
