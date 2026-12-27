// @layer unit. Arguments that do not fit, in the words of the command's own schema.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { COMMANDS } from './registry.ts';

const ID = 'the id of a held build as `load`, `change` and `builds` print it, b and 12 hex digits';
const BUILD = { build_id: 'b0123456789ab' } as const;

const FieldsSchema = z.record(z.string(), z.unknown());

const told = (name: string, args: unknown): string => {
  const misfit = COMMANDS.find(({ listed }) => listed.name === name)?.misfit(args);
  return misfit?.refusal.message.replace(/^.*?nothing was done\. /u, '') ?? 'it fits';
};

const rank = (list: object): string => told('rank', { ...BUILD, list });
const change = (one: object): string => told('change', { ...BUILD, changes: [one] });

describe('another word for an argument', () => {
  it('is taken and never listed: `id` of a listing, the tree of `show`', () => {
    expect(told('listing', { id: 'L0123456789' })).toBe('it fits');
    expect(told('show', { ...BUILD, part: 'tree' })).toBe('it fits');
    const listed = JSON.stringify(
      COMMANDS.filter(({ listed: { name } }) => name === 'listing' || name === 'show'),
    );
    expect(listed).not.toMatch(/"id"|"tree"/u);
  });

  it('is refused beside the first one, and a wrong value names those of the help', () => {
    expect(told('listing', { id: 'L0123456789', item_id: 'L0123456789' })).toBe(
      'Unrecognized key: "id"',
    );
    expect(told('listing', { id: 5 })).toMatch(/^`item_id` is 5, it takes a text: /u);
    expect(told('show', { ...BUILD, part: 'constructor' })).toMatch(
      /^`part` is "constructor", it takes one of "items", "skills", "passives", /u,
    );
  });
});

describe('arguments that do not fit', () => {
  it('say what is missing and what it is', () => {
    expect(rank({ list: 'runes', slot: 'Body Armour' })).toBe(
      '`list.socket` is missing: the number of the socket, 1 is the first',
    );
    expect(told('compare', BUILD)).toBe(`\`other_build_id\` is missing: ${ID}`);
    expect(change({ kind: 'anoint' })).toBe(
      '`changes.0.notable` is missing: the name or the id of a notable passive, null takes the anoint off',
    );
  });

  it('say what stands there and what it takes', () => {
    expect(told('stats', { build_id: 5 })).toBe(`\`build_id\` is 5, it takes a text: ${ID}`);
    expect(rank({ list: 'runes', slot: 'Gloves', socket: 1.5 })).toBe(
      '`list.socket` is 1.5, it takes a whole number: the number of the socket, 1 is the first',
    );
    expect(change({ kind: 'anoint', notable: true })).toBe(
      '`changes.0.notable` is true, which does not fit: the name or the id of a notable passive, null takes the anoint off',
    );
    expect(told('stats', 'all')).toBe('What was given is "all", it takes an object');
  });

  it('name what an object inside the arguments takes when a name in it is wrong', () => {
    expect(change({ kind: 'flask', slot: 'Flask 1', on: true, off: 1 })).toBe(
      'changes.0: Unrecognized key: "off", it takes kind, slot, on',
    );
    expect(rank({ list: 'items', slot: 'Gloves', page: 2 })).toBe(
      'list: Unrecognized key: "page", it takes list, slot',
    );
  });

  it('say the form of a value beside an argument that takes one value alone', () => {
    expect(told('load', { ladder: { account: 'A', name: 'B' }, game: 'poe2' })).toContain(
      'it takes a text: a ladder player as one text `<account>/<name>`',
    );
  });

  it('keep the words a schema has of its own', () => {
    expect(rank({})).toContain('the name of a `list` is missing or wrong');
  });

  it('never read as the library wrote them, whatever command is called', () => {
    for (const { listed } of COMMANDS) {
      const fields = Object.keys(FieldsSchema.parse(listed.args['properties']));
      const wrong = Object.fromEntries(fields.map((field) => [field, [null]]));
      const both = [told(listed.name, {}), told(listed.name, wrong)].join('\n');
      expect(both).not.toMatch(/Invalid (?:input|option)|undefined/u);
    }
  });
});
