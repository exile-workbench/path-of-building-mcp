// @layer e2e. The built server between a client and the real engines: only the processes show that standard output holds nothing but the protocol, that Path of Building of both games answers, that two servers run side by side, that a closed pipe leaves neither a server nor an engine, in the middle of a load too, and that a full pipe of standard error stops nothing.
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadScaledMs, spawnTracked, tempFolder } from '@exile-workbench/config/testing';
import { parseJson } from '@exile-workbench/contracts';
import { createDisk } from '@exile-workbench/pob/disk';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import product from '../../../package.json' with { type: 'json' };
import { aloneCommands } from './alone.ts';

const APP = fileURLToPath(new URL('../', import.meta.url));
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const TEST_MS = loadScaledMs(60_000);
const POE1_BUILD = join(REPO, 'vendor/pob1/spec/TestBuilds/3.13/OccVortex.xml');
const POE2_BUILD = join(REPO, 'tools/pob-corpus/builds/p2-made-two-sets.xml');

const CALLS = 1500;
const ANSWERS_MS = loadScaledMs(15_000);

const linesOf = (stream: ReturnType<typeof spawnTracked>['stdout']): string[] => {
  const lines: string[] = [];
  if (stream !== null) {
    createInterface({ input: stream }).on('line', (line) => lines.push(line));
  }
  return lines;
};

const saidBy = async (exe: string, args: readonly string[]): Promise<readonly string[]> => {
  const child = spawnTracked(exe, args, { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] });
  const [out, err] = [linesOf(child.stdout), linesOf(child.stderr)];
  await once(child, 'close');
  if (child.exitCode !== 0) {
    throw new Error(`${exe} ended with ${String(child.exitCode)}: ${[...out, ...err].join('\n')}`);
  }
  return out;
};

/** The node processes among these and their children. */
const nodesOf = async (pids: readonly number[]): Promise<readonly number[]> => {
  const any = pids.map((pid) => `ParentProcessId=${String(pid)} OR ProcessId=${String(pid)}`);
  const ask = `Get-CimInstance Win32_Process -Filter "Name='node.exe' AND (${any.join(' OR ')})" | ForEach-Object ProcessId`;
  const listed = await saidBy(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', ask]);
  return listed.map(Number);
};

const MessageSchema = z.looseObject({ jsonrpc: z.literal('2.0'), id: z.number() });

const FIRST = {
  method: 'initialize',
  params: {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'by-hand', version: '1.0.0' },
  },
} as const;

describe('the built server', () => {
  let temp = '';
  const after = new AsyncDisposableStack();
  beforeAll(async () => {
    temp = after.use(await tempFolder('pob-mcp-')).path;
    const tsdown = join(APP, 'node_modules', 'tsdown', 'dist', 'run.mjs');
    await saidBy(process.execPath, [tsdown, '--out-dir', join(temp, 'dist')]);
  }, TEST_MS);
  afterAll(async () => after.disposeAsync());

  const command = (): readonly string[] => [
    join(temp, 'dist', 'path-of-building-mcp.mjs'),
    ...['--data-dir', join(temp, 'data'), '--max-engines', '1'],
  ];
  const logOf = (folder: string): string =>
    new TextDecoder().decode(createDisk().readNow(join(temp, 'data', folder, 'server.log')));

  /** The SDK's own client. */
  const bySdk = async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [...command()],
      stderr: 'ignore',
    });
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(transport);
    return { client, pid: transport.pid ?? 0 };
  };

  /** The pipes themselves: each line of standard output is seen, and so is the exit code. */
  const byHand = (stderr: 'ignore' | 'pipe' = 'ignore') => {
    const child = spawnTracked(process.execPath, command(), { stdio: ['pipe', 'pipe', stderr] });
    const lines = linesOf(child.stdout);
    const ask = async (id: number, request: object): Promise<string> => {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...request })}\n`);
      return expect
        .poll(() => lines[id - 1], { timeout: TEST_MS })
        .toBeDefined()
        .then(() => lines[id - 1] ?? '');
    };
    return { child, lines, ask };
  };

  it(
    'two at once load a build of each game, each in a folder of its own, and end with their clients',
    async () => {
      const sdk = await bySdk();
      const hand = byHand();
      expect(sdk.client.getServerVersion()?.version).toBe(product.version);
      const { tools } = await sdk.client.listTools();
      expect(tools.map(({ name }) => name)).toEqual(
        aloneCommands().map(({ name }) => `pob_${name}`),
      );

      const load = (file: string) => ({ name: 'pob_load', arguments: { file } });
      await hand.ask(1, FIRST);
      const [poe1, poe2] = await Promise.all([
        sdk.client.callTool(load(POE1_BUILD), { timeout: TEST_MS }),
        hand.ask(2, { method: 'tools/call', params: load(POE2_BUILD) }),
      ]);
      expect(JSON.stringify(poe1)).toMatch(/Loaded build b[0-9a-f]{12}.*Occultist/u);
      expect(poe2).toMatch(/Loaded build b[0-9a-f]{12}.*Deadeye/u);
      expect(
        hand.lines.map((line) => parseJson(line, MessageSchema, 'a message of the protocol').ok),
      ).toEqual([true, true]);

      const nodes = await nodesOf([sdk.pid, hand.child.pid ?? 0]);
      expect(nodes).toHaveLength(4);
      const exited = once(hand.child, 'exit');
      hand.child.stdin?.end();
      await Promise.all([exited, sdk.client.close()]);
      expect(hand.child.exitCode).toBe(0);
      expect(await nodesOf(nodes)).toEqual([]);
      for (const log of ['1', '2'].map(logOf)) {
        expect(log).toMatch(/"command":"load","outcome":"answered"[\s\S]+"msg":"stopped"/u);
      }
    },
    TEST_MS,
  );

  it(
    'answers a client that never reads standard error, and ends when it leaves in the middle of a load',
    async () => {
      const { child, lines, ask } = byHand('pipe');
      await ask(1, FIRST);
      const none = await ask(2, {
        method: 'tools/call',
        params: { name: 'pob_load', arguments: {} },
      });
      expect(none).toMatch(/bad-arguments: .*character_json/u);
      expect(none).not.toMatch(/link|ladder/u);

      // Each call leaves a line in the log: far more than a pipe holds.
      const builds = { method: 'tools/call', params: { name: 'pob_builds', arguments: {} } };
      const calls = Array.from({ length: CALLS }, (_, at) =>
        JSON.stringify({ jsonrpc: '2.0', id: at + 3, ...builds }),
      );
      child.stdin?.write(`${calls.join('\n')}\n`);
      await expect.poll(() => lines.length, { timeout: ANSWERS_MS }).toBe(CALLS + 2);

      const load = { name: 'pob_load', arguments: { file: POE1_BUILD } };
      const last = { jsonrpc: '2.0', id: CALLS + 3, method: 'tools/call', params: load };
      child.stdin?.write(`${JSON.stringify(last)}\n`);
      const pid = child.pid ?? 0;
      await expect.poll(async () => nodesOf([pid]), { timeout: TEST_MS }).toHaveLength(2);
      const nodes = await nodesOf([pid]);
      const exited = once(child, 'exit');
      child.stdin?.end();
      await exited;
      expect(child.exitCode).toBe(0);
      expect(lines).toHaveLength(CALLS + 2);
      expect(await nodesOf(nodes)).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'says in one line that its data folder cannot be made',
    async () => {
      const [program = ''] = command();
      const child = spawnTracked(process.execPath, [program, '--data-dir', join(program, 'data')], {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      const said = linesOf(child.stderr);
      await once(child, 'close');
      expect(child.exitCode).toBe(1);
      expect(said).toEqual([
        expect.stringMatching(/^path-of-building-mcp: --data-dir: the folder .* cannot be used: /u),
      ]);
    },
    TEST_MS,
  );
});
