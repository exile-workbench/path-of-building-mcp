// @layer unit. S48 R24 / AC18: S40's command list holds the built-in commands, then the ones added at start; a name already listed is refused.
import { describe, expect, it } from 'vitest';
import { createCommandRegistry, POB_COMMANDS, type AddedCommand } from './registry.ts';

const addedOf = (name: string): AddedCommand => ({
  listed: { name, purpose: 'A sample command.', args: { type: 'object' } },
  run: async () => Promise.resolve({ ok: true, text: name, data: null }),
});

describe('command registry', () => {
  it('lists a plugin command beside the built-in ones and refuses a clash', async () => {
    const registry = createCommandRegistry();
    const builtIn = POB_COMMANDS[0]?.name ?? 'load';

    const first = registry.add(addedOf('sample.count'));
    const again = registry.add(addedOf('sample.count'));
    const clash = registry.add(addedOf(builtIn));
    const ran = await registry.added('sample.count')?.run({}, new AbortController().signal);

    expect([first, again, clash]).toEqual([null, 'name clash', 'name clash']);
    expect(registry.listed().map((c) => c.name)).toEqual([
      ...POB_COMMANDS.map((c) => c.name),
      'sample.count',
    ]);
    expect(registry.added(builtIn)).toBeUndefined();
    expect(ran).toEqual({ ok: true, text: 'sample.count', data: null });
  });
});
