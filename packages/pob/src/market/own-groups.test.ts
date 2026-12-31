// @layer unit. The groups of a caller's own query: which are refused before a search, what their filters become, and how they read in words.
import { parseJsonText } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { createSiteStats, type SiteLines } from './deps.ts';
import { askedOf, askedWords, GroupSchema, groupsReady, type Group } from './own-groups.ts';
import { POB, readVendor } from './plan/site.testkit.ts';

const SPIRIT = { id: 'explicit.stat_1' } as const;
const OFF = { ...SPIRIT, disabled: true } as const;

const listed = (): SiteLines => new Map([['explicit.stat_1', ['# to Spirit']]]);

const ready = (groups: readonly Group[], from: 'query' | 'link' = 'query') =>
  groupsReady(groups, { lines: listed(), from });

const refusalOf = (read: ReturnType<typeof ready>): string =>
  read.ok ? 'read' : `${read.error.code}: ${read.error.message}`;

describe('a group that cannot mean what was asked', () => {
  it.each(['and', 'not', 'count', 'weight', 'weight2', 'if'])(
    'is one of the type %s without a filter',
    (type) => {
      expect(
        refusalOf(
          ready([
            { type: 'and', filters: [SPIRIT] },
            { type, filters: [] },
          ]),
        ),
      ).toBe(
        `bad-arguments: Group 2 of \`stats\`, of the type ${type}, holds no filter. Nothing was searched.`,
      );
    },
  );

  it.each([
    ['has no `filters`', { type: 'count' }, 'holds no filter'],
    ['has all of them off', { type: 'count', filters: [OFF] }, 'holds no filter'],
    [
      'counts to more than it holds',
      { type: 'count', value: { min: 2 }, filters: [SPIRIT, OFF] },
      'asks for at least 2 of its lines and holds 1, so no item can have them',
    ],
    [
      'counts to more in a text',
      { type: 'count', value: { min: '2' }, filters: [SPIRIT] },
      'asks for at least 2 of its lines and holds 1',
    ],
    ['has a filter of another shape', { type: 'and', filters: [{ text: 'x' }] }, 'exactly one of'],
    ['names a line twice', { type: 'and', filters: [{ ...SPIRIT, line: 'x' }] }, 'exactly one of'],
  ])('is one that %s', (_, group, words) => {
    expect(refusalOf(ready([group]))).toContain(words);
  });

  it.each(['poe1', 'poe2'] as const)('is told how to name a line that %s has once', (game) => {
    const lines = createSiteStats((of) => readVendor(`${POB[of]}/src/Data/TradeSiteStats.lua`))(
      game,
    );
    const read = ready([{ type: 'and', filters: [{}] }]);
    const hint = read.ok ? '' : (read.error.hint ?? '');
    const example = parseJsonText(/for example (\{.*\}); /u.exec(hint)?.[1] ?? '');

    expect(example).toMatchObject({ ok: true, value: { value: { min: 10 } } });
    const filters = GroupSchema.parse({
      type: 'and',
      filters: [example.ok ? example.value : null],
    });
    expect(groupsReady([filters], { lines, from: 'query' })).toMatchObject({
      value: [{ filters: [{ id: 'explicit.stat_3299347043', value: { min: 10 } }] }],
    });
  });

  it('is none that is off or counts to all it holds', () => {
    const groups = [
      { type: 'count', filters: [], disabled: true },
      { type: 'count', value: { min: 1 }, filters: [SPIRIT] },
    ];

    expect(ready(groups)).toEqual({ ok: true, value: groups });
  });

  it('is in a link not the empty one the page of the site writes itself', () => {
    const page = { type: 'and', filters: [] };

    expect(ready([page], 'link')).toEqual({ ok: true, value: [page] });
    expect(refusalOf(ready([page, { type: 'count', filters: [] }], 'link'))).toContain(
      'Group 2 of `stats`, of the type count, holds no filter',
    );
  });
});

describe('the words of a line', () => {
  it.each(['and', 'not', 'count', 'weight', 'if'])('stand for its id in a group %s', (type) => {
    const value = { min: 5 } as const;
    const line = { line: '+30 to spirit', type: 'explicit', value } as const;

    expect(ready([{ type, filters: [line] }])).toEqual({
      ok: true,
      value: [{ type, filters: [{ ...SPIRIT, value }] }],
    });
  });
});

describe('the asked groups in words', () => {
  it('leave out what is off and count the lines past the twelfth', () => {
    const groups = [
      { type: 'count', value: { min: 2 }, filters: Array.from({ length: 14 }, () => SPIRIT) },
      { type: 'not', filters: [{ ...SPIRIT, value: { min: 3, max: 9 } }, OFF] },
      { type: 'and', filters: [SPIRIT], disabled: true },
    ];
    const asked = askedOf(groups, listed());
    const words = askedWords(asked);

    expect(asked.map(({ lines }) => lines.length)).toEqual([14, 1]);
    expect(words).toMatch(/^a count of \(min 2\): "# to Spirit" \(explicit\), .* and 2 more; /u);
    expect(words).toMatch(/; none of: "# to Spirit" \(explicit, min 3, max 9\)$/u);
  });
});
