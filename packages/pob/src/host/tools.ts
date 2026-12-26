// Path of Building's commands as the tools of an MCP server: one tool per command of the list. The host brings the transport.
import type { PobCommand } from '@exile-workbench/contracts/pob';
import {
  McpServer,
  type CallToolResult,
  type StandardSchemaWithJSON,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import { annotationsOf } from './effects.ts';
import type { Ran, RunPob } from './runner.ts';

export type ToolServerDeps = {
  /** What the server calls itself to a client. */
  readonly name: string;
  readonly version: string;
  /** Read per server, so a plugin's command added at start is listed. */
  readonly commands: () => readonly PobCommand[];
  readonly run: RunPob;
  /** What a client tells its model of the server as a whole. */
  readonly instructions?: string;
  /** Its commands reach nothing outside this PC, and a client is told so. */
  readonly asksNoSite?: boolean;
};

// The command parses its own arguments, so a wrong one is refused with the same words on every face: the SDK only shows the schema.
const shown = (args: PobCommand['args']): StandardSchemaWithJSON => {
  const schema = (): Record<string, unknown> => ({ ...args });
  return {
    '~standard': {
      version: 1,
      vendor: 'exile-workbench',
      jsonSchema: { input: schema, output: schema },
      validate: (value) => ({ value }),
    },
  };
};

// As `ew-pob` prints a refusal: the code, the message, the hint.
const refusalText = (refused: Exclude<Ran, { readonly ok: true }>): string => {
  const hint = 'hint' in refused ? `\nhint: ${refused.hint}` : '';
  return `${refused.code}: ${refused.message}${hint}`;
};

const toolResult = (ran: Ran): CallToolResult =>
  'ok' in ran && ran.ok
    ? { content: [{ type: 'text', text: ran.text }] }
    : { content: [{ type: 'text', text: refusalText(ran) }], isError: true };

const ArgsSchema = z.record(z.string(), z.unknown());

export const createToolServer = (deps: ToolServerDeps): McpServer => {
  const { name: own, version, commands, run, instructions } = deps;
  const reach = { asksNoSite: deps.asksNoSite === true };
  const server = new McpServer(
    { name: own, version },
    {
      // The list is fixed while the host runs: no client needs a stream for its changes.
      capabilities: { tools: { listChanged: false } },
      ...(instructions === undefined ? {} : { instructions }),
    },
  );
  for (const { name, purpose, args } of commands()) {
    server.registerTool(
      `pob_${name}`,
      {
        description: purpose,
        inputSchema: shown(args),
        annotations: annotationsOf(name, reach),
      },
      async (given, ctx) => toolResult(await run(name, ArgsSchema.parse(given), ctx.mcpReq.signal)),
    );
  }
  return server;
};
