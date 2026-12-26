// @layer unit. S41 R3, R28 to R32, AC28, AC34 to AC37, AC55: the pool on a fake clock, fake processes and a fake machine.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import {
  DEADLINE_MS,
  EXIT_WAIT_MS,
  got,
  IDLE_MS,
  lost,
  REFUSED,
  WAITS,
} from './fake-process.testkit.ts';
import { GB, good, lifeIn, poolRig, wrong } from './pool.testkit.ts';

const EXTRA_IDLE_MS = 60_000;

describe('a row with another base', () => {
  it('is measured on a new engine and named after a second difference', async () => {
    const t = poolRig();
    t.world.max = 1;
    const seen: number[] = [];
    const accept = (value: unknown): boolean => {
      seen.push(lifeIn(value));
      return lifeIn(value) === 1;
    };
    const once = t.ask('once', { runId: 'r', accept });
    await t.boot(1);
    t.nth(1).answer(t.lifeOf(2));
    await flush();
    // The second engine comes from the first one's exit, and proves itself too.
    expect([once(), t.nth(1).kills(), t.started().length]).toEqual([WAITS, 1, 1]);
    t.nth(1).exit(1);
    await t.boot(2);
    expect(t.rows(2)).toEqual(['once']);
    t.nth(2).answer(t.lifeOf(1));
    await flush();
    expect(once()).toEqual({ kind: 'answered', reply: t.lifeOf(1) });
    expect(seen).toEqual([2, 1]);

    const twice = t.ask('twice', { runId: 'r', accept });
    t.nth(2).answer(t.lifeOf(3));
    t.nth(2).exit(1);
    await t.boot(3);
    t.nth(3).answer(t.lifeOf(4));
    await flush();
    expect(twice()).toEqual(lost('not-accepted'));
    expect([seen, t.nth(3).kills(), t.started().length]).toEqual([[2, 1, 3, 4], 1, 3]);
  });

  it('goes to a new engine though another one is free, and to that one when no new one can come', async () => {
    const t = poolRig();
    t.list('r', 12);
    await t.boot(1);
    await t.boot(2);
    const row = t.ask('row', { accept: (value) => lifeIn(value) === 1 });
    t.nth(1).answer(t.lifeOf(1));
    expect(t.rows(1).at(-1)).toBe('row');
    t.nth(1).answer(t.lifeOf(2));
    t.nth(2).answer(t.lifeOf(1));
    expect(t.rows(2)).not.toContain('row');

    // The cap falls to the engine that is left.
    t.world.max = 1;
    t.nth(1).exit(1);
    t.nth(2).answer(t.lifeOf(1));
    expect(t.rows(2).at(-1)).toBe('row');
    t.nth(2).answer(t.lifeOf(1));
    await flush();
    expect(row()).toEqual({ kind: 'answered', reply: t.lifeOf(1) });
  });

  it('that dies on the engine after the refused one says so, for it did not die twice', async () => {
    const t = poolRig();
    const row = t.ask('row', { accept: () => false });
    await t.boot(1);
    t.nth(1).answer(good());
    await t.boot(2);
    t.nth(2).exit(5);
    await flush();
    expect(row()).toEqual(lost('engine-died', { says: 'died on the second try of this request' }));
  });

  it('a fault in the look of the caller is the caller’s, the engine works on', async () => {
    const t = poolRig();
    const fault = new Error('no such output');
    const faulty = t.ask('faulty', {
      accept: () => {
        throw fault;
      },
    });
    const next = t.ask('next');
    await t.boot(1);
    t.nth(1).answer(good());
    await t.row(1, 'next');
    expect([faulty(), next()]).toEqual([{ kind: 'rejected', error: fault }, got('next')]);
    expect(t.nth(1).kills()).toBe(0);
  });
});

describe('a new engine', () => {
  it('proves itself on the reference build or never takes a request', async () => {
    const t = poolRig();
    const [a, b] = [t.ask('a'), t.ask('b')];
    t.nth(1).ready();
    expect(t.nth(1).xmls()).toEqual(['reference poe2']);
    t.nth(1).answer(wrong());
    await flush();
    expect([a(), t.nth(1).kills(), t.rows(1)]).toEqual([WAITS, 1, []]);
    expect(t.engines.state().lastDeath?.reason).toBe('it read its reference build wrong');

    t.nth(1).exit(1);
    t.nth(2).ready();
    t.nth(2).answer(wrong());
    t.nth(2).exit(1);
    const late = t.ask('late');
    await flush();
    const off = lost('off', { says: 'Life, Mana' });
    expect([a(), b(), late()]).toEqual([off, off, off]);
    expect([t.rows(2), t.started().length]).toEqual([[], 2]);

    // The other game is not touched.
    const other = t.ask('other', { game: 'poe1' });
    await t.boot(3);
    await t.row(3, 'other');
    expect(other()).toEqual(got('other'));
  });

  it('that is proven starts the count anew, and one that fails the request counts as wrong', async () => {
    const t = poolRig();
    const a = t.ask('a');
    t.nth(1).ready();
    t.nth(1).answer(REFUSED);
    t.nth(1).exit(1);
    await t.boot(2);
    await t.row(2, 'a');
    expect(a()).toEqual(got('a'));
    t.nth(2).exit(1);

    const b = t.ask('b');
    t.nth(3).ready();
    t.nth(3).answer(wrong());
    t.nth(3).exit(1);
    await t.boot(4);
    await t.row(4, 'b');
    expect(b()).toEqual(got('b'));
  });

  it('that hangs in its proof ends at the deadline of the request it is for', async () => {
    const t = poolRig();
    const a = t.ask('a');
    t.nth(1).ready();
    await t.advance(DEADLINE_MS);
    expect([a(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), 1]);
  });

  it('that fails beside a sound one costs no row, and the next try waits for a row', async () => {
    const t = poolRig();
    t.world.game = false;
    const rows = t.list('r', 30);
    await t.boot(1);
    expect(t.started()).toHaveLength(3);
    for (const n of [2, 3]) {
      t.nth(n).exit(9);
    }
    await flush();
    expect(t.started()).toHaveLength(3);
    await t.row(1, 'r 1');
    expect(t.started().length).toBeGreaterThan(3);
    await t.drain();
    expect(rows.map((row) => row())).toEqual(t.names('r', 30).map(got));
  });
});

describe('the game starts', () => {
  it('engines above the cap end after their rows and no row is lost', async () => {
    const t = poolRig();
    t.world.game = false;
    const rows = t.list('r', 80);
    for (let n = 1; n <= 6; n += 1) {
      await t.boot(n);
    }
    expect(t.living()).toBe(6);

    t.setGame(true);
    await flush();
    expect(t.started().map((p) => p.kills())).toEqual([0, 0, 0, 0, 0, 0]);
    for (let n = 1; n <= 4; n += 1) {
      const row = t.rows(n).at(-1) ?? '';
      await t.row(n, row);
      expect([t.nth(n).kills(), t.rows(n).at(-1)]).toEqual([1, row]);
    }
    await t.row(5);
    expect(t.started().map((p) => p.kills())).toEqual([1, 1, 1, 1, 0, 0]);
    for (let n = 1; n <= 4; n += 1) {
      t.nth(n).exit(1);
    }
    await t.drain();
    expect(rows.map((row) => row())).toEqual(t.names('r', 80).map(got));
    expect(t.started()).toHaveLength(6);
  });

  it('a game with nothing waiting gives its engine first, an idle one at once', async () => {
    const t = poolRig();
    t.ask('one', { game: 'poe1' });
    await t.boot(1);
    await t.row(1, 'one');
    t.list('r', 5);
    await t.boot(2);
    t.world.max = 1;
    t.setGame(true);
    expect([t.nth(1).kills(), t.nth(2).kills()]).toEqual([1, 0]);
    await t.row(2);
    expect(t.nth(2).kills()).toBe(0);
  });
});

describe('memory', () => {
  it('a low reserve or a fat engine ends it after its row, one always stays', async () => {
    const t = poolRig();
    t.world.game = false;
    const rows = t.list('r', 40);
    for (const n of [1, 2, 3]) {
      await t.boot(n);
    }
    expect(t.living()).toBe(4);
    await t.boot(4);

    t.world.freeGb = 0;
    expect(t.started().map((p) => p.kills())).toEqual([0, 0, 0, 0]);
    for (const n of [1, 2, 3]) {
      t.nth(n).answer(t.named(t.rows(n).at(-1) ?? ''), undefined, 0.5 * GB);
      expect(t.nth(n).kills()).toBe(1);
      t.nth(n).exit(1);
    }
    t.nth(4).answer(t.named(t.rows(4).at(-1) ?? ''), undefined, 0.5 * GB);
    expect([t.nth(4).kills(), t.living()]).toEqual([0, 1]);

    // A fat one ends too, the next one comes in its place.
    t.nth(4).answer(t.named(t.rows(4).at(-1) ?? ''), undefined, 1.5 * GB + 1);
    expect(t.nth(4).kills()).toBe(1);
    t.nth(4).exit(1);
    expect(t.started()).toHaveLength(5);
    await t.drain();
    expect(rows.map((row) => row())).toEqual(t.names('r', 40).map(got));
  });
});

describe('grow and shrink', () => {
  it('a short list keeps one engine and an idle extra one ends after 60 s', async () => {
    const t = poolRig();
    t.list('short', 11);
    await t.boot(1);
    for (let i = 0; i < 11; i += 1) {
      await t.row(1);
    }
    expect(t.started()).toHaveLength(1);

    t.list('long', 12);
    expect(t.started()).toHaveLength(2);
    await t.boot(2);
    await t.drain();
    await t.advance(EXTRA_IDLE_MS - 1);
    expect([t.nth(1).kills(), t.nth(2).kills()]).toEqual([0, 0]);
    await t.advance(1);
    expect(t.nth(1).kills() + t.nth(2).kills()).toBe(1);
    const last = t.nth(1).kills() === 0 ? t.nth(1) : t.nth(2);
    // The last one of its game keeps S40's 600 s, from its own last row.
    await t.advance(IDLE_MS - EXTRA_IDLE_MS - 1);
    expect(last.kills()).toBe(0);
    await t.advance(1);
    expect(last.kills()).toBe(1);
  });

  it('a row of an engine that is still starting goes to the first one that is free', async () => {
    const t = poolRig();
    t.list('r', 12);
    expect(t.started()).toHaveLength(2);
    await t.boot(1);
    for (let i = 0; i < 12; i += 1) {
      await t.row(1);
    }
    expect(t.rows(1)).toEqual(t.names('r', 12));
    await t.boot(2);
    expect(t.rows(2)).toEqual([]);
  });

  it('an engine that does not get ready for 60 s is not given one request after the other', async () => {
    const t = poolRig();
    t.list('r', 30);
    await t.boot(1);
    await t.advance(DEADLINE_MS - 1);
    await t.row(1);
    await t.advance(2);
    expect(t.nth(2).kills()).toBe(0);
    await t.row(1);
    expect(t.nth(2).kills()).toBe(1);
  });
});

describe('whose turn', () => {
  it('a single request goes first, lists take turns and the other game gets a place', async () => {
    const t = poolRig();
    t.world.max = 1;
    for (const runId of ['a', 'b', 'c', 'd']) {
      t.list(runId, 3);
    }
    await t.boot(1);
    await t.row(1, 'a 1');
    t.ask('single');
    for (const name of ['b 1', 'single', 'c 1', 'd 1', 'a 2']) {
      await t.row(1, name);
    }
    expect(t.rows(1).at(-1)).toBe('b 2');

    const other = t.ask('other', { game: 'poe1' });
    expect(t.nth(1).kills()).toBe(0);
    await t.row(1, 'b 2');
    expect([t.nth(1).kills(), t.started().length]).toEqual([1, 1]);
    t.nth(1).exit(1);
    await t.boot(2);
    await t.row(2, 'other');
    expect(other()).toEqual(got('other'));
    // And the first one has its place again.
    expect(t.nth(2).kills()).toBe(1);
    t.nth(2).exit(1);
    await t.boot(3);
    expect(t.rows(3)).toEqual(['c 2']);
  });

  it('with one seat a run holds it for ten rows, a single request of the other game gets it after one', async () => {
    const t = poolRig();
    t.world.max = 1;
    t.list('two', 30);
    const one = t.names('one', 16).map((name) => t.ask(name, { game: 'poe1', runId: 'one' }));
    await t.boot(1);
    for (let i = 1; i <= 10; i += 1) {
      expect(t.nth(1).kills()).toBe(0);
      await t.row(1);
    }
    expect([t.nth(1).kills(), t.rows(1)]).toEqual([1, t.names('two', 10)]);
    t.nth(1).exit(1);
    await t.boot(2);
    expect(t.rows(2)).toEqual(['one 1']);

    const single = t.ask('single');
    expect(t.nth(2).kills()).toBe(0);
    await t.row(2, 'one 1');
    expect(t.nth(2).kills()).toBe(1);
    t.nth(2).exit(1);
    await t.boot(3);
    await t.row(3, 'single');
    expect(single()).toEqual(got('single'));
    expect(t.rows(3).at(-1)).toBe('two 11');
    await t.drain();
    expect(one.every((row) => row().kind === 'answered')).toBe(true);
  });

  it('a 17th waiting single request of a game is busy, the rows of a run are not counted', async () => {
    const t = poolRig();
    t.world.max = 1;
    const rows = t.list('r', 40);
    const singles = Array.from({ length: 18 }, (_, i) => t.ask(`single ${String(i)}`));
    const other = t.ask('other', { game: 'poe1' });
    await flush();
    // The first one took the starting engine from a row, sixteen wait.
    expect(singles.map((look) => look())).toEqual([
      ...Array.from({ length: 17 }, () => WAITS),
      lost('busy', { says: '16 requests' }),
    ]);
    expect([other(), ...rows.map((row) => row())]).toEqual(Array.from({ length: 41 }, () => WAITS));
    await t.drain();
    expect(rows.map((row) => row())).toEqual(t.names('r', 40).map(got));
  });

  it('a single request takes the engine that starts for a row', async () => {
    const t = poolRig();
    t.list('r', 2);
    const single = t.ask('single');
    await t.boot(1);
    expect(t.rows(1)).toEqual(['single']);
    await t.row(1, 'single');
    expect([single(), t.rows(1)]).toEqual([got('single'), ['single', 'r 1']]);
  });

  it('a run that is cancelled gives its turns to the others, its row at work ends unused', async () => {
    const t = poolRig();
    const run = new AbortController();
    const gone = t.list('gone', 5, run.signal);
    const kept = t.list('kept', 2);
    await t.boot(1);
    run.abort(new Error('cancelled'));
    await flush();
    expect(gone.map((row) => row().kind)).toEqual(gone.map(() => 'rejected'));
    expect(t.nth(1).kills()).toBe(0);
    await t.drain();
    expect(t.rows(1)).toEqual(['gone 1', 'kept 1', 'kept 2']);
    expect(kept.map((row) => row())).toEqual([got('kept 1'), got('kept 2')]);
  });
});

describe('a process that does not go', () => {
  it('takes its seat alone, and with every seat taken the requests answer off', async () => {
    const t = poolRig();
    const rows = t.list('r', 12);
    await t.boot(1);
    await t.boot(2);
    await t.advance(DEADLINE_MS - 1);
    await t.row(2);
    await t.advance(1 + EXIT_WAIT_MS);
    expect([rows[0]?.(), t.nth(1).kills()]).toEqual([lost('engine-timeout'), 1]);
    await t.row(2);
    expect(t.nth(2).kills()).toBe(0);

    await t.advance(DEADLINE_MS + EXIT_WAIT_MS);
    expect(rows.at(-1)?.()).toEqual(lost('off', { says: 'still there' }));
    expect(t.started()).toHaveLength(2);
    t.nth(1).exit(1);
    const again = t.ask('again');
    await t.boot(3);
    await t.row(3, 'again');
    expect(again()).toEqual(got('again'));
  });
});

describe('the stop of the pool', () => {
  it('answers every request of both games off, starts none and hears the game no more', async () => {
    const t = poolRig();
    const rows = [...t.list('r', 12), t.ask('other', { game: 'poe1' })];
    await t.boot(1);
    const stopped = t.stop();
    const after = t.ask('after');
    await flush();
    expect([...rows, after].map((row) => row())).toEqual([...rows, after].map(() => lost('off')));
    expect([stopped(), t.listeners()]).toEqual([false, 0]);
    for (const engine of t.started()) {
      engine.exit(1);
    }
    await flush();
    expect([stopped(), t.started().length, t.pending()]).toEqual([true, 2, 0]);
  });
});
