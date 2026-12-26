// @layer unit. S41 R1 to R7, R13, R37, AC19, T5.1: one change measured and told whole, refused whole, and held against the record of its build.
import { describe, expect, it } from 'vitest';
import type { Change, Tried } from '../engine/protocol.ts';
import { bench, twoSetsWorld } from './commands.testkit.ts';
import type { Bench, World } from './commands.testkit.ts';

const BUFFER = [{ kind: 'passive', add: 'heavy buffer' }] as const;
const RING = 'Rarity: RARE\nDoom Loop\nGold Ring\n+50 to maximum Life';

const takes = (changes: readonly Change[], id: number): boolean =>
  changes.some(
    (change) =>
      change.kind === 'passive' && change.act === 'add' && change.path.some((p) => p.id === id),
  );

const world = (over: Partial<World> = {}): World => ({
  ...twoSetsWorld(),
  told: (changes) =>
    takes(changes, 10)
      ? { outputs: { CombinedDPS: 1500, TotalEHP: 1000, ColdResist: -60, MissingColdResist: 65 } }
      : {},
  ...over,
});

const triesOf = ({ requests }: Bench) =>
  requests.flatMap((request) => (request.op === 'try' ? [request.changes] : []));

describe('try', () => {
  it('answers in its first line, then what breaks, what is lost and gained, then what it all stands on', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    const text = await t.text('try', { build_id: id, changes: BUFFER });
    const lines = text.split('\n');

    expect(lines[0]).toMatch(
      /^This change BREAKS the build: Cold resistance \(%\), its cap is \d+\. .*from 1,217 to 1,500 \(\+23\.\d+%\)/u,
    );
    const order = ['Breaks:', 'Worse:', 'Better:', 'What these numbers stand on:'].map((part) =>
      lines.indexOf(part),
    );
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(text).toContain('passive heavy buffer: measured');
    expect(text).toContain('Passives taken, 2 points: Attribute, Heavy Buffer. 3 left to spend');
    expect(text).toContain(`Nothing was changed: build ${id} is as it was.`);
    expect(await t.text('builds', {})).not.toContain('made by a change');
  });

  it('says why when nothing moves, in its first line', async () => {
    const t = bench({ world: world() });
    const text = await t.text('try', {
      build_id: await t.load(),
      changes: [{ kind: 'passive', remove: 'Blood Rush' }],
    });

    expect(text).toMatch(
      /^This change moves nothing at all: The same as now: nothing was changed/u,
    );
  });

  it('holds the text of an item and names the id a later call takes, with the same numbers', async () => {
    const t = bench({
      world: world({
        moved: ({ items }) =>
          items.some(({ name }) => name === 'Doom Loop') ? { Life: 5000 } : {},
      }),
    });
    const id = await t.load();
    const byText = await t.text('try', {
      build_id: id,
      changes: [{ kind: 'item', slot: 'Ring 1', text: RING }],
    });
    const held = /is held as (i[0-9a-f]{12}):/u.exec(byText)?.[1] ?? 'none';
    const byId = await t.text('try', {
      build_id: id,
      changes: [{ kind: 'item', slot: 'Ring 1', id: held }],
    });

    expect(byText).toContain('Doom Loop, Gold Ring in Ring 1: measured');
    expect(byText).toMatch(/- Life: from .* to 5,000/u);
    // An item by its text is one to buy, so the answer asks for a guide first. One he holds is not.
    const [first, ...rest] = byText.split('\n');
    expect(first).toContain("The guide's row is missing: no guide is set");
    expect(byId.replace(`item ${held} in Ring 1`, 'Doom Loop, Gold Ring in Ring 1')).toBe(
      rest.join('\n'),
    );
  });

  it('refuses an unknown name with the closest ones, and no candidate reaches the engine', async () => {
    const t = bench({ world: world() });
    const answer = await t.text('try', {
      build_id: await t.load(),
      changes: [...BUFFER, { kind: 'passive', add: 'Heavy Bufer' }],
    });

    expect(answer).toMatch(
      /^unknown-passive: "passive heavy buffer, passive Heavy Bufer" is refused, nothing was changed: .*no passive "Heavy Bufer"\.\nhint: the closest ones: "Heavy Buffer"/u,
    );
    // The control row alone.
    expect(triesOf(t)).toEqual([[]]);
  });

  it("refuses with PoB's own reason what PoB does not take, and what it did not hold is no zero", async () => {
    const refused = (code: 'does-not-fit' | 'not-applied'): Bench =>
      bench({
        world: world({
          told: (changes) =>
            changes.length === 0 ? {} : { refused: { code, message: 'PoB says no' } },
        }),
      });
    const [fit, held] = [refused('does-not-fit'), refused('not-applied')];

    expect(await fit.text('try', { build_id: await fit.load(), changes: BUFFER })).toBe(
      'does-not-fit: "passive heavy buffer" is refused, nothing was changed: PoB says no\nhint: none',
    );
    expect(await held.text('try', { build_id: await held.load(), changes: BUFFER })).toMatch(
      /^not-applied: "passive heavy buffer" was not measured/u,
    );
  });

  it('refuses an empty list, an empty reason and a build that is held no more', async () => {
    const t = bench({ world: world() });
    const id = await t.load();

    expect(await t.text('try', { build_id: id, changes: [] })).toMatch(/^bad-arguments: /u);
    expect(await t.text('try', { build_id: id, changes: BUFFER, skip_guide: '' })).toMatch(
      /^bad-arguments: /u,
    );
    t.disk.files.clear();
    const gone = bench({ world: world() });
    expect(await gone.text('try', { build_id: id, changes: BUFFER })).toMatch(
      new RegExp(`^unknown-build: No build "${id}" is held`, 'u'),
    );
  });

  it('leaves a caller that went with no answer', async () => {
    const caller = new AbortController();
    const t = bench({
      world: world(),
      before: async (request) => {
        await Promise.resolve();
        if (request.op === 'try' && request.changes.length > 0) {
          caller.abort(new Error('the caller left'));
          caller.signal.throwIfAborted();
        }
        return null;
      },
    });
    const id = await t.load();

    await expect(t.run('try', { build_id: id, changes: BUFFER }, caller.signal)).rejects.toThrow(
      'the caller left',
    );
  });
});

/** Engines that read this Life of the build itself, a new one at each control row. The load read 1000. */
const drifting = (lives: readonly number[], atControl: () => void = () => undefined): Bench => {
  let time = -1;
  const world = { ...twoSetsWorld(), moved: () => ({ Life: 1000 }) };
  const { state } = world;
  return bench({
    world,
    before: async (request) => {
      await Promise.resolve();
      if (request.op !== 'try') {
        return null;
      }
      if (request.changes.length === 0) {
        time += 1;
        atControl();
      }
      const Life = lives[Math.min(time, lives.length - 1)] ?? 0;
      const side = { facts: state.facts, outputs: new Map([...state.outputs, ['Life', Life]]) };
      const notes = {
        ...{ notRead: [], noModel: [], conditions: [], carried: [], leftBehind: [] },
        ...{ assumed: [], removed: [], path: null, touched: [] },
      };
      const value: Tried = { base: side, after: side, notes };
      return { ok: true, value };
    },
  });
};

describe('the base against the record of the build (R3)', () => {
  const config = [{ kind: 'config', option: 'conditionEnemyShocked', value: true }] as const;

  it('is recorded by the first control row, and one engine that drifts is asked no more', async () => {
    const t = drifting([1000, 1001, 1000]);
    const id = await t.load();
    // A build of an earlier version has no numbers in its record.
    for (const [path, file] of t.disk.files) {
      t.disk.files.set(path, {
        ...file,
        text: file.text.replace(/"measured":\{.*\}/u, '"measured":null}'),
      });
    }
    const first = await t.text('try', { build_id: id, changes: config });
    const controls = (): number => triesOf(t).filter((changes) => changes.length === 0).length;
    expect([first.includes('WARNING: the record'), controls()]).toEqual([false, 1]);

    const second = await t.text('try', { build_id: id, changes: config });
    expect([second.includes('WARNING: the record'), controls()]).toEqual([false, 3]);
  });

  it('two that agree put the record right and the answer says so', async () => {
    const t = drifting([1000, 1001, 1001, 1001]);
    const id = await t.load();
    await t.text('try', { build_id: id, changes: config });

    expect(await t.text('try', { build_id: id, changes: config })).toMatch(
      /WARNING: the record of this build was wrong: .* They differ in Life/u,
    );
    expect(await t.text('try', { build_id: id, changes: config })).not.toContain(
      'WARNING: the rec',
    );
  });

  it('no two alike show no number at all', async () => {
    const t = drifting([1000, 1001, 1002]);
    const id = await t.load();
    await t.text('try', { build_id: id, changes: config });

    expect(await t.text('try', { build_id: id, changes: config })).toMatch(
      /^base-differs: Build b[0-9a-f]{12} itself reads otherwise .* They differ in Life\./u,
    );
  });

  it('a disk that takes no record costs a note, not the numbers', async () => {
    const t = drifting([1001], () => {
      t.disk.broken = 'EACCES';
    });
    const text = await t.text('try', { build_id: await t.load(), changes: config });

    expect(text).toContain('could not be recorded: the stored build');
    expect(text).toContain('conditionEnemyShocked = true: measured');
  });
});
