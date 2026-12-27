// @layer unit. What `load` says and leaves out, what it refuses before PoB and after it, a stage taken with the load.
import { deflateSync } from 'node:zlib';
import { parseJson } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { corpusState } from '../answers/answers.testkit.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { bench, stagedFacts, twoSetsWorld, xmlOf } from './commands.testkit.ts';

const passives = (over: Partial<BuildFacts['passives']>): Partial<BuildFacts> => ({
  passives: {
    allocated: [1, 2, 3].map((id) => ({
      ...{
        id,
        name: 'Life',
        type: 'Normal',
        ascendancy: null,
        isQuestReward: false,
        choice: null,
        weaponSet: 0,
        lines: [],
      },
    })),
    asked: [1, 2, 3],
    unknown: [],
    questRewards: null,
    ...over,
  },
});

const FILE = 'C:\\Builds\\Кольцо "ö" 1.xml'.replaceAll('"', '');

const RecordSchema = z.object({
  source: z.object({ kind: z.string() }),
  measured: z.object({ pin: z.string(), outputs: z.record(z.string(), z.unknown()) }),
});

describe('load', () => {
  it('writes the numbers of the first measurement into the record of the build, of a stage too', async () => {
    const t = bench({
      world: {
        ...twoSetsWorld(stagedFacts()),
        moved: ({ sets }) => ({ Life: sets.trees.active === 3 ? 333 : 222 }),
      },
    });
    await t.text('load', { xml: xmlOf('poe2'), stage: 'Late' });
    const { commit: pin } = corpusState('p2-made-two-sets').versions;

    const stored = [...t.disk.files]
      .filter(([path]) => path.includes('\\pob\\builds\\'))
      .map(([, { text }]) => parseJson(text, RecordSchema, 'stored build'));
    expect(stored).toMatchObject([
      { value: { source: { kind: 'xml' }, measured: { pin, outputs: { Life: 222 } } } },
      { value: { source: { kind: 'change' }, measured: { pin, outputs: { Life: 333 } } } },
    ]);
  });

  it('says on its second line which worn item the character cannot use', async () => {
    const world = twoSetsWorld({
      ...passives({}),
      warnings: ['You do not meet the Intelligence requirement of Blight Ward, Havoc Raiment'],
    });
    const moved = (): Readonly<Record<string, number>> => ({ Int: 109, ReqInt: 113 });
    const text = await bench({ world: { ...world, moved } }).text('load', { xml: xmlOf('poe2') });
    expect(text.split('\n')[1]).toMatch(
      /^CANNOT BE USED NOW: Blight Ward, Havoc Raiment asks for Intelligence /u,
    );
  });

  it('refuses a build that lost more than half of its passives', async () => {
    const lost = bench({
      world: twoSetsWorld(passives({ asked: [1, 2, 3, 4, 5, 6, 7], unknown: [6, 7] })),
    });
    const text = await lost.text('load', { xml: xmlOf('poe2') });
    expect(text).toMatch(
      /^bad-build: Build b[0-9a-f]{12} was not loaded: of the 7 passives its active tree lists PoB holds 3 after the load, fewer than half.* 2 of them are unknown/u,
    );
    expect(await lost.text('builds', {})).toContain('No build is held');

    const half = bench({ world: twoSetsWorld(passives({ asked: [1, 2, 3, 4, 5, 6] })) });
    expect(await half.text('load', { xml: xmlOf('poe2') })).toContain('Loaded build');
  });

  it('names what the load left out, and says so when it is nothing', async () => {
    const state = corpusState('p2-made-two-sets');
    const t = bench({
      world: twoSetsWorld({
        ...passives({ asked: [1, 2, 3, 41, 42], unknown: [42] }),
        items: [itemWithLines('Ring 1', ['Projectiles Return to you'])],
      }),
    });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text).toContain("- 1 passives this PoB's tree does not hold, by id: 42");
    expect(text).toContain(
      '- 1 passives PoB knows and did not allocate: they give nothing in the numbers below, and PoB does not say why. The tree in Path of Building shows whether a path to them is missing. By id: 41',
    );
    expect(text).toContain('- 1 item lines PoB does not understand');
    for (const warning of state.facts.warnings) {
      expect(text.split(warning).length, warning).toBe(2);
    }
    const whole = bench({ world: twoSetsWorld(passives({})) });
    expect(await whole.text('load', { xml: xmlOf('poe2') })).toContain(
      'Left out by the load: nothing. Every passive, gem and item of the active sets is in, every item of the other sets can be read, and every item line of the active set is understood',
    );
    const link = bench({ world: twoSetsWorld(passives({ asked: [] })) });
    expect(await link.text('load', { xml: xmlOf('poe2') })).toContain(
      '- not known how many passives: the active tree names none by its id',
    );
  });

  it('names the gems and items PoB dropped, beside the numbers of every later answer too', async () => {
    const lost: BuildFacts['lost'] = {
      gems: ['Bogus Support'],
      items: [
        { slot: 'Weapon 1', name: 'Corpus Bow, Bogus Bow Of Nothing', why: 'unread' },
        { slot: 'Ring 3', name: 'Corpus Loop, Iron Ring', why: 'not worn' },
      ],
      elsewhere: [],
      mainSkill: null,
    };
    const t = bench({ world: twoSetsWorld({ ...passives({}), lost }) });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text).not.toContain('Left out by the load: nothing');
    expect(text).toContain('- 1 gems PoB does not know, they give nothing: Bogus Support');
    expect(text).toContain(
      '- 1 items PoB could not read, they give nothing: Weapon 1: Corpus Bow, Bogus Bow Of Nothing',
    );
    expect(text).toContain(
      '- 1 items PoB read and did not put on, they give nothing: Ring 3: Corpus Loop, Iron Ring',
    );
    const id = /b[0-9a-f]{12}/u.exec(text)?.[0];
    const stats = await t.text('stats', { build_id: id });
    expect(stats).toContain(
      '- 1 gems of the build are unknown to this PoB and give nothing here: Bogus Support',
    );
    expect(stats).toContain(
      '- 1 items of the build could not be read by this PoB and give nothing here: Weapon 1: Corpus Bow, Bogus Bow Of Nothing',
    );
    expect(await t.text('show', { build_id: id, part: 'items' })).toContain(
      'Weapon 1: Corpus Bow, Bogus Bow Of Nothing, PoB could not read it: it gives nothing',
    );
  });

  it('names the items of the other sets PoB could not read, with their set', async () => {
    const elsewhere = [
      { slot: 'Weapon 1', name: 'Bogus Bow', set: 3 },
      { slot: 'Jewel 123', name: 'Bogus Jewel', set: 1 },
    ];
    const lost = { gems: [], items: [], elsewhere, mainSkill: null };
    const t = bench({ world: twoSetsWorld({ ...stagedFacts(), ...passives({}), lost }) });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text).not.toContain('Left out by the load: nothing');
    expect(text).toContain(
      '- 2 items PoB could not read in sets that are not active, they give nothing there: item set "Late", Weapon 1: Bogus Bow; tree "Early", Jewel 123: Bogus Jewel',
    );
  });

  it('says which skill the file names when PoB took another one', async () => {
    const lost = {
      ...{ gems: [], items: [], elsewhere: [] },
      mainSkill: { name: 'Ice Shot', known: true },
    };
    const t = bench({ world: twoSetsWorld({ ...passives({}), lost }) });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text).toContain(
      'Main skill: PoB took Lightning Arrow, the file names Ice Shot. Every figure of damage and cost below is of Lightning Arrow',
    );
    expect(text).not.toContain('as the build was saved');
  });

  it('says which skill of the Squire it took for a file that names none', async () => {
    const others = [{ skill: 'Tempest Bell', damage: 0 }];
    const his = { hisSkill: { skill: 'Whirling Assault', damage: 900, others } };
    const text = await bench({ world: { ...twoSetsWorld(passives({})), his } }).text('load', {
      xml: xmlOf('poe2'),
    });
    expect(text).toContain('is measured, Whirling Assault (900). The others: Tempest Bell (0)');
  });

  it('refuses a build whose main skill is a gem PoB does not know', async () => {
    const lost = {
      gems: ['Bogus Skill'],
      ...{ items: [], elsewhere: [] },
      mainSkill: { name: 'Bogus Skill', known: false },
    };
    const t = bench({ world: twoSetsWorld({ ...passives({}), lost }) });
    expect(await t.text('load', { xml: xmlOf('poe2') })).toMatch(
      /^bad-build: Build b[0-9a-f]{12} was not loaded: its main skill "Bogus Skill" is a gem this PoB does not know, .*Lightning Arrow/u,
    );
    expect(await t.text('builds', {})).toContain('No build is held');
  });

  it('holds a file under its name, kept exact, with the id first in the answer', async () => {
    const t = bench();
    t.disk.files.set(FILE, { text: xmlOf('poe2'), modifiedAtMs: 1 });
    const text = await t.text('load', { file: FILE });
    expect(text).toMatch(/^Loaded build b[0-9a-f]{12} "Кольцо ö 1"\. Give b/u);
    expect(text).toContain(`loaded from the file ${FILE}`);
    expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
  });

  it('takes the code out of a saved page and out of its state, with a stage and no game', async () => {
    const pobCode = deflateSync(xmlOf('poe2')).toString('base64');
    const found = { data: { data: { name: 'Spark', pobCode } } };
    const state = JSON.stringify({ userGeneratedDocumentBySlug: found });
    const t = bench({ world: twoSetsWorld(stagedFacts()) });
    const page = 'C:\\Builds\\page.html';
    const alone = 'C:\\Builds\\state.json';
    t.disk.files.set(page, {
      text: `<script>window.__PRELOADED_STATE__=${state};</script>`,
      modifiedAtMs: 1,
    });
    t.disk.files.set(alone, { text: state, modifiedAtMs: 1 });

    for (const file of [page, alone]) {
      const text = await t.text('load', { file, stage: 'Late' });
      expect(text).toContain('It stands on the stage "Late"');
      expect(text).toContain('The export code of the page "Spark" of mobalytics.gg');
      expect(await t.text('load', { file, game: 'poe2' })).toMatch(
        /^bad-arguments: This form takes no `game`/u,
      );
    }
  });

  it('refuses a stage with the .json of a character', async () => {
    const t = bench();
    const file = 'C:\\Builds\\his.json';
    t.disk.files.set(file, { text: '{"character":{}}', modifiedAtMs: 1 });
    expect(await t.text('load', { file, stage: 'Late' })).toMatch(
      /^bad-arguments: A character has no stages/u,
    );
  });

  it('leaves a held build its name and its file when its own text comes back', async () => {
    const t = bench({ world: twoSetsWorld() });
    t.disk.files.set(FILE, { text: xmlOf('poe2'), modifiedAtMs: 1 });
    const id = /b[0-9a-f]{12}/u.exec(await t.text('load', { file: FILE }))?.[0] ?? '';
    const listed = async (): Promise<string> =>
      (await t.text('builds', {})).replace(/loaded .* UTC/u, 'loaded');
    const first = await listed();
    expect(first).toContain(FILE);

    await t.text('load', { xml: xmlOf('poe2') });
    expect(await listed()).toBe(first);
    // A long export stands in a file named by the build's id.
    const exported = `C:\\exports\\${id}.xml`;
    t.disk.files.set(exported, { text: xmlOf('poe2'), modifiedAtMs: 2 });
    await t.text('load', { file: exported });
    expect(await listed()).toBe(first);
  });

  it('takes one of file, code and xml', async () => {
    const t = bench();
    const code = deflateSync(xmlOf('poe2')).toString('base64url');
    expect(await t.text('load', { code })).toContain('loaded from an export code');
    for (const args of [{}, { code, xml: xmlOf('poe2') }]) {
      expect(await t.text('load', args)).toMatch(/^bad-arguments: .*exactly one of `file`/u);
    }
  });

  it('refuses a file or a text before any engine and quotes none of it', async () => {
    const t = bench();
    const bomb = deflateSync(Buffer.alloc(11_000_000, 'secret ')).toString('base64url');
    const refused = [
      [{ file: '\\\\server\\share\\b.xml' }, 'file-unreadable'],
      [{ file: 'C:\\Builds' }, 'file-unreadable'],
      [{ file: 'C:\\Builds\\NUL.xml' }, 'file-unreadable'],
      [{ code: bomb }, 'bad-build'],
      [{ code: 'https://pobb.in/secret' }, 'bad-build'],
      [{ xml: '<html>secret</html>' }, 'bad-build'],
    ] as const;
    for (const [args, code] of refused) {
      const text = await t.text('load', args);
      expect(text.startsWith(`${code}: `), text).toBe(true);
      expect(text).not.toContain('secret');
    }
    expect(t.requests).toEqual([]);
  });

  it('on a stage holds the file as it is and the stage beside it', async () => {
    const t = bench({ world: twoSetsWorld(stagedFacts()) });
    t.disk.files.set(FILE, { text: xmlOf('poe2'), modifiedAtMs: 1 });
    const text = await t.text('load', { file: FILE, stage: 'late' });
    expect(text).toContain('It stands on the stage "Late"');
    expect(text).toContain('Active stage: "Late"');
    expect(text).toContain('Tree: "Late", one of 3');
    const builds = await t.text('builds', {});
    expect(builds).toContain(`from the file ${FILE}`);
    expect(builds).toMatch(/"Кольцо ö 1, stage Late", .*a change of b/u);

    const plain = bench({ world: twoSetsWorld(stagedFacts()) });
    expect(await plain.text('load', { xml: xmlOf('poe2'), stage: 'Middle' })).not.toContain(
      'It stands on the stage',
    );
    expect(await plain.text('load', { xml: xmlOf('poe2', 'two'), stage: 'Endgame' })).toMatch(
      /^unknown-stage: [\s\S]*"Early", "Middle", "Late"/u,
    );
    expect(plain.pob.state().builds?.held).toBe(1);
  });

  it('says that PoB did not name the main skill when there is none', async () => {
    const t = bench({ world: twoSetsWorld({ mainSkill: null, skillGroups: [] }) });
    const text = await t.text('load', { xml: xmlOf('poe2') });
    expect(text).toContain('Main skill: none is set in this build, so no damage is measured');
    expect(text).toContain('Life: ');
  });
});
