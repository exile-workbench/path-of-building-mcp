// @layer unit. The hints of each command: a new one that says nothing of what it does to the user's files is found here.
import { describe, expect, it } from 'vitest';
import { POB_COMMANDS } from '../commands/registry.ts';
import { annotationsOf } from './effects.ts';

const hinted = (name: string) => annotationsOf(name, { asksNoSite: false });

describe('the hints of the commands', () => {
  it('are missing for those alone that ask a site', () => {
    const none = POB_COMMANDS.filter(({ name }) => hinted(name).readOnlyHint === undefined);

    expect(new Set(none.map(({ name }) => name))).toEqual(
      new Set(['characters', 'listing', 'outfit', 'price', 'search', 'upgrades']),
    );
  });

  it('call `save` the one that can destroy', () => {
    const destroys = POB_COMMANDS.filter(({ name }) => hinted(name).destructiveHint === true);

    expect(destroys.map(({ name }) => name)).toEqual(['save']);
  });
});
