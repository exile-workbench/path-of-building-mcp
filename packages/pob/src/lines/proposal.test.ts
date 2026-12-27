// @layer unit. The second build beside an import, where each of its things comes from, and what PoB did not take of it.
import { describe, expect, it } from 'vitest';
import { gem, group, mainSkill } from '../answers/answers.testkit.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, ConfigOption } from '../engine/protocol.ts';
import { playedLines, type Lines } from './lines.testkit.ts';
import { fakePool } from '../commands/pool.testkit.ts';
import { carryOver, carryRows, propose } from './proposal.ts';

const option = (name: string): ConfigOption => ({
  ...{ name, label: name, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
});
const options = [option('conditionUnknownToTheTable')] as const;

const state = (word: 'on' | 'off', name: 'Spark' | 'Arc'): Partial<BuildFacts> => ({
  flasks: [{ slot: 'Flask 1', kind: 'flask', name: 'Life', on: word === 'on' }],
  items: [equippedItem({ slot: 'Flask 1', base: 'Life Flask' })],
  mainSkill: mainSkill(name, { group: name === 'Arc' ? 1 : 2 }),
  skillGroups: [
    { ...group([gem('Arc')]), position: 1 },
    { ...group([gem('Spark')]), position: 2 },
  ],
  config: {
    ...{ input: new Map(word === 'on' ? [[options[0].name, true]] : []), defaults: [], read: [] },
    ...{ placeholder: new Map(), customMods: [] },
  },
});

const ask = async (t: Lines, now: Awaited<ReturnType<Lines['add']>>) => {
  const line = (await t.lines.lineOf(now.build.id)) ?? '';
  const done = await propose({ line, now }, { ...t, nowMs: t.nowMs }, t.call);
  return done.ok
    ? { ...done.value, text: [...done.value.rows, ...done.value.numbers].join('\n') }
    : done.error;
};

const twoBuilds = async (t: Lines) => {
  const earlier = await t.add('saved', 'file', { facts: state('on', 'Spark') });
  t.advance(3 * 3_600_000);
  const now = await t.add('fresh', 'import', {
    ...{ facts: state('off', 'Arc'), source: { kind: 'import' }, from: earlier.build.id },
  });
  return { earlier, now };
};

describe('the proposal', () => {
  it('is a second build, each row with the build it comes from, the bare import untouched and first', async () => {
    const t = playedLines({ options, after: state('on', 'Spark') });
    const { earlier, now } = await twoBuilds(t);
    const bare = await t.call.builds.get(now.build.id);
    const done = await ask(t, now);
    expect(done).toMatchObject({ build: { build: { label: 'the fresh, carried' } } });
    const text = 'text' in done ? done.text : '';
    const id = ('build' in done ? done.build?.build.id : null) ?? '';
    expect(text.split('\n').slice(0, 5)).toEqual([
      `Two builds: ${now.build.id} is the character as it came, ${id} is a proposal, the same with the earlier state of ${earlier.build.id} "the saved", 3 hours old. Nothing was put into ${now.build.id}; give the id of the one you take to the next command`,
      `- Flask 1 (Life): now off, then on, from ${earlier.build.id}`,
      `- conditionUnknownToTheTable: now not set, then yes, source not checked, from ${earlier.build.id}`,
      `- Main skill: now Arc, then Spark, from ${earlier.build.id}`,
      `Nothing of the parts asked of ${earlier.build.id} stayed behind`,
    ]);
    const heads = [now.build.id, id].map((one) => text.indexOf(`The numbers of ${one}`));
    expect(heads[0]).toBeGreaterThan(0);
    expect(heads[1]).toBeGreaterThan(heads[0] ?? Infinity);
    expect(await t.call.builds.get(now.build.id)).toEqual(bare);
    // Nobody named it yet, so it is no earlier state.
    const line = (await t.lines.lineOf(id)) ?? '';
    expect(await t.lines.earlier(line)).toMatchObject({ value: { id: earlier.build.id } });
  });

  it('names what PoB refused and takes the rest, and holds one build however many lists it tried', async () => {
    const t = playedLines({ options, refuses: 'config', after: state('on', 'Arc') });
    const { earlier, now } = await twoBuilds(t);
    const done = await ask(t, now);
    const text = 'text' in done ? done.text : '';
    expect(text).toContain(
      '- conditionUnknownToTheTable: it did not go over as yes. PoB did not keep the config.',
    );
    expect(text).not.toContain('conditionUnknownToTheTable: now');
    expect(text).toContain('- Flask 1 (Life): now off, then on');
    expect(text).toContain(
      'WARNING: the main skill reads Arc after all changes, not Spark: pick it with `change`',
    );
    expect(t.tried.at(-1)).toEqual(['flask', 'main-skill']);
    expect((await t.call.builds.list()).map(({ label }) => label)).toEqual([
      'the fresh, carried',
      'the fresh',
      'the saved',
    ]);
    expect(text).toContain(`Not carried over from ${earlier.build.id}:`);
  });

  it('moves all skills to the set they all had, and tells which did not go, as nothing refuses it', async () => {
    const told = 'not on weapon set 2: Eviscerate (Main Hand weapon is not usable with this skill)';
    const t = playedLines({ told: [told] });
    const on = (weaponSets: readonly number[]) => ({
      skillGroups: [{ ...group([gem('Spark')]), weaponSets }],
    });
    const earlier = await t.add('saved', 'file', { facts: on([2]) });
    const { id } = earlier.build;
    const now = await t.add('fresh', 'import', { facts: on([1, 2]), from: id });
    const inUse = (read: typeof now, set: number) => ({
      ...read,
      build: {
        ...read.build,
        xml: read.build.xml.replace('<Played', `<Items weaponSet="${String(set)}"/><Played`),
      },
    });
    const { xml } = inUse(earlier, 2).build;
    const kept = { id, label: earlier.build.label, atMs: 0, xml };
    // PoB's answer to "every skill on set 2" for the earlier build: nothing moves, or one that he kept elsewhere does.
    const carriedWhere = async (sets: readonly number[]) =>
      carryOver({ earlier: kept, now: inUse(now, 1) }, t.make, {
        ...t.call,
        engines: fakePool(async (request, { signal }) => {
          const known = { ...request, xml: earlier.build.xml };
          const asked = request.op === 'measure' ? { ...request, ...known } : request;
          const reply = await t.call.engines.ask('poe2', asked, { signal });
          const isMoved = request.op === 'measure' && request.changes[0]?.kind === 'weapon-sets';
          return isMoved && reply.ok && 'facts' in reply.value
            ? { ok: true, value: { ...reply.value, facts: { ...reply.value.facts, ...on(sets) } } }
            : reply;
        }),
      });
    const done = await carriedWhere([2]);
    expect(done).toMatchObject({ ok: true, value: { told: [told], leftOut: [] } });
    expect(done.ok ? carryRows(done.value) : []).toContain(`- measured with: ${told}`);
    expect(await carriedWhere([1, 2])).toMatchObject({
      value: { told: [], changes: [{ change: { kind: 'weapon-sets', skill: '#1.1', sets: [2] } }] },
    });
  });

  it('gives an earlier build that is held no more its id back', async () => {
    const t = playedLines({ options });
    const { earlier, now } = await twoBuilds(t);
    const builds = { ...t.call.builds };
    const gone = new Set([earlier.build.id]);
    const call = {
      ...t.call,
      builds: {
        ...builds,
        get: async (id: string) => (gone.has(id) ? Promise.resolve(null) : builds.get(id)),
        put: async (build: Parameters<typeof builds.put>[0]) => {
          gone.delete(build.id);
          return builds.put(build);
        },
      },
    };
    await ask({ ...t, call }, now);
    expect([...gone]).toEqual([]);
  });

  it('says that there is no earlier state and what to set, or that the file of the line is broken', async () => {
    const t = playedLines();
    const alone = await t.add('fresh', 'import', { source: { kind: 'import' }, game: 'poe1' });
    expect(await ask(t, alone)).toMatchObject({
      build: null,
      rows: [
        `No earlier state: no file, change or carry stands in the line of ${alone.build.id}, so nothing is proposed`,
        'Set with `change` what an import lacks: the main skill, the flasks, the enemy and the conditions of the config. Bandit, major and minor pantheon are not known unless the JSON named them. Then name that build with `state`: each later `load` of this character gives it to a second build',
      ],
    });
    const { now } = await twoBuilds(t);
    const line = (await t.lines.lineOf(now.build.id)) ?? '';
    const lines: Lines['lines'] = {
      ...t.lines,
      earlier: async () =>
        Promise.resolve({ kind: 'broken', file: `${line}.json`, reason: 'it holds no line' }),
    };
    const broken = await ask({ ...t, lines: { ...lines, lineOf: t.lines.lineOf } }, now);
    expect('text' in broken ? broken.text : '').toContain(
      `WARNING: whether there is an earlier state is not known, the file ${line}.json of the line gives none: it holds no line.`,
    );
  });
});
