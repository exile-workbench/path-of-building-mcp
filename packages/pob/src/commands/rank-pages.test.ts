// @layer unit. A rank longer than one answer: read whole over its pages, with nothing measured twice.
import { flush } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { ordinal } from '../builds/build-id.ts';
import { bench } from './commands.testkit.ts';
import { hanging, take, world } from './rank.testkit.ts';

describe('a rank longer than one answer', () => {
  const NEXT =
    /^\d+ more rows? follows?: `run` with `run_id` (?<id>\w+), `rows` (?<rows>\d+) and `page` (?<page>\d+) /mu;
  const candidatesOf = (count: number) =>
    Array.from({ length: count }, (_, at) => ({
      name: `candidate ${String(at)} ${'x'.repeat(60)}`,
      changes: take('Blood Rush').changes,
    }));
  const namesIn = (text: string): readonly string[] =>
    text.match(/(?<=: |^\d+\. )candidate \d+/gmu) ?? [];
  const tableNames = (text: string): readonly string[] =>
    namesIn(
      text
        .split('\n')
        .filter((line) => /^\d+\. /u.test(line))
        .join('\n'),
    );

  it('is read whole by the calls its last lines name, every candidate once, with nothing measured again', async () => {
    const t = bench({ world: world() });
    const asked = { build_id: await t.load(), candidates: candidatesOf(103), rows: 300 };
    const pages = [await t.text('rank', asked)];
    const measured = t.requests.length;
    for (let next = NEXT.exec(pages[0] ?? '')?.groups; next !== undefined;) {
      const { id, rows, page } = next;
      const args = { run_id: id, rows: Number(rows), page: Number(page) };
      const text = await t.text('run', args);
      pages.push(text);
      next = NEXT.exec(text)?.groups;
    }

    expect(pages[0]).toMatch(
      /^Page 1 of \d, rows 1 to \d+ of 103: .*\nThe best that breaks nothing: /u,
    );
    expect(pages.flatMap(tableNames).toSorted(ordinal)).toEqual(
      candidatesOf(103)
        .map(({ name }) => name.replace(/ x+$/u, ''))
        .toSorted(ordinal),
    );
    expect(pages.every((page) => page.length <= TEXT_LIMIT)).toBe(true);
    expect(pages.map((page) => page.includes('Enemy states set in the config'))).toEqual(
      pages.map((_, at) => at === 0),
    );
    expect(t.requests).toHaveLength(measured);
  });

  it('with a page of its own reads the held run, and without one measures nothing', async () => {
    const t = bench({ world: world() });
    const asked = { build_id: await t.load(), candidates: candidatesOf(5), rows: 2 };

    expect(await t.text('rank', { ...asked, page: 2 })).toMatch(
      /^bad-arguments: No run of this `rank` call is held.*Nothing was measured\.\nhint: the same call without `page`/u,
    );
    expect(t.pob.state().runs).toEqual([]);
    await t.text('rank', asked);
    const third = await t.text('rank', { ...asked, page: 3, wait_s: 1 });
    expect(third).toMatch(/^Page 3 of 3, rows 5 to 5 of 5: it is the last one\n/u);
    expect(await t.text('rank', { ...asked, page: 4 })).toMatch(
      /^bad-arguments: .*no page 4 here/u,
    );
    expect(t.pob.state().runs).toHaveLength(1);
    // Page 1 is the call without a page: it measures anew.
    expect(await t.text('rank', { ...asked, page: 1 })).toMatch(/^Page 1 of 3, /u);
    expect(t.pob.state().runs).toHaveLength(2);
  });

  it('joins the equal call that still runs, whatever page it reads', async () => {
    const t = hanging(3);
    const asked = { build_id: await t.load(), candidates: candidatesOf(5), rows: 2, wait_s: 0 };
    await t.text('rank', asked);
    await flush(200);

    expect(await t.text('rank', { ...asked, page: 2 })).toMatch(
      /^Page 2 of 2, rows 3 to 3 of 3: it is the last one\nNOT FINISHED: 3 of 5 rows done/u,
    );
    expect(t.pob.state().runs).toHaveLength(1);
  });

  it('is the one kind of run beside why that has pages', async () => {
    const t = bench({ world: world() });
    const id = await t.load();
    await t.text('compare', { build_id: id, other_build_id: await t.load('other') });
    const { runId = '' } = t.pob.state().runs[0] ?? {};

    expect(await t.text('run', { run_id: runId, page: 2 })).toMatch(
      /^bad-arguments: A run of `compare` has no pages/u,
    );
  });
});
