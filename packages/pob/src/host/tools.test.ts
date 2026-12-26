// @layer module. The tools a host shows, as an SDK client in the same process reads them (it sets its own timers): the list with its schemas and instructions, a run with its arguments, and a refusal with its hint as a tool error.
import type { PobCommand } from '@exile-workbench/contracts/pob';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import type { RunPob } from './runner.ts';
import { createToolServer } from './tools.ts';

const STATS = {
  name: 'stats',
  purpose: 'Reads the numbers of a held build',
  args: { type: 'object', properties: { build_id: { type: 'string' } } },
} as const;

const connected = async (run: RunPob, commands: readonly PobCommand[] = [STATS]) => {
  const about = { name: 'a-host', version: '1.2.3', instructions: 'Start with pob_load' };
  const server = createToolServer({ ...about, commands: () => commands, run, asksNoSite: true });
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(far), client.connect(near)]);
  return client;
};

describe('the tools of a host', () => {
  it('are its commands, and a run gets the command with its arguments', async () => {
    const client = await connected(async (command, args) =>
      Promise.resolve({ ok: true, text: `${command} ${JSON.stringify(args)}`, data: null }),
    );

    expect(client.getServerVersion()).toMatchObject({ name: 'a-host', version: '1.2.3' });
    expect(client.getInstructions()).toBe('Start with pob_load');
    expect((await client.listTools()).tools).toMatchObject([
      { name: 'pob_stats', description: STATS.purpose, inputSchema: STATS.args },
    ]);
    expect(
      await client.callTool({ name: 'pob_stats', arguments: { build_id: 'b1' } }),
    ).toMatchObject({ content: [{ type: 'text', text: 'stats {"build_id":"b1"}' }] });
    await client.close();
  });

  it('say which of them read alone, and that a save can replace a file', async () => {
    const named = ['stats', 'change', 'save', 'of a plugin'].map((name) => ({ ...STATS, name }));
    const run = async () => Promise.resolve({ ok: true, text: '', data: null } as const);
    const client = await connected(run, named);

    expect((await client.listTools()).tools.map(({ annotations }) => annotations)).toEqual([
      { readOnlyHint: true, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      { openWorldHint: false },
    ]);
    await client.close();
  });

  it('give a refusal as a tool error, with its hint', async () => {
    const client = await connected(async () =>
      Promise.resolve({ ok: false, code: 'off', message: 'nothing runs', hint: 'build again' }),
    );

    expect(await client.callTool({ name: 'pob_stats', arguments: {} })).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'off: nothing runs\nhint: build again' }],
    });
    await client.close();
  });
});
