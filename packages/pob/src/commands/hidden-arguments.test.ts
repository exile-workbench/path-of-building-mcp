// @layer unit. The refusals of a host that shows less of a command: they offer no form of `load` that it left out, and every form without such a host.
import { describe, expect, it } from 'vitest';
import type { Call } from './command.ts';
import { bench } from './commands.testkit.ts';
import { inCommonOf } from './in-common.ts';
import { loadCommand } from './load.ts';

const LEFT_OUT = ['link', 'character', 'fresh', 'ladder'] as const;

const saidTo = async (args: unknown, hidden?: Call['hiddenArguments']): Promise<string> => {
  const { deps } = bench();
  const call = { ...inCommonOf(deps), signal: new AbortController().signal };
  const done = await loadCommand.run(
    args,
    hidden === undefined ? call : { ...call, hiddenArguments: hidden },
  );
  return done.ok ? done.text : `${done.message} ${done.hint ?? ''}`;
};

describe('a refused `load`', () => {
  it.each([
    ['with no form', {}],
    ['with an argument nobody knows', { path: 'C:\\a.xml' }],
  ])('%s names only the forms its host shows', async (_, args) => {
    const alone = await saidTo(args, { load: LEFT_OUT });
    const whole = await saidTo(args);

    expect(alone).toMatch(/file.*code.*xml.*character_json/u);
    expect(alone).not.toMatch(/link|`?character\b(?!_)`?[,:]|fresh|ladder/u);
    for (const form of ['link', 'character', 'ladder']) {
      expect(whole).toContain(form);
    }
  });
});
