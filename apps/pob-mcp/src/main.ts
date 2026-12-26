// The MCP server of Path of Building on its own: one process a client starts and talks to over standard input and output. Nothing but the protocol goes to standard output; the log goes to a file, and to standard error only what ends the start. It ends with its input, and its engines with it.
import { availableParallelism, freemem } from 'node:os';
import { join } from 'node:path';
import type { PobRunAnswer } from '@exile-workbench/contracts/pob';
import type { Machine } from '@exile-workbench/pob';
import {
  createRunner,
  createToolServer,
  openPob,
  type HostLogger,
} from '@exile-workbench/pob/host';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { pino, stdTimeFunctions } from 'pino';
import { createClock } from './adapters/clock.ts';
import { appendTo, holdFile } from './adapters/fs.ts';
import {
  aloneCommands,
  HIDDEN_ARGUMENTS,
  INSTRUCTIONS,
  NO_DOORS,
  NO_MARKET,
  SAVE_RULES,
} from './alone.ts';
import { holdFolder } from './data-folder.ts';
import { HELP, PROGRAM, readFlags, type ServeFlags } from './flags.ts';

/** Set by the build (tsdown.config.ts). */
declare const POB_MCP_VERSION: string;

/** A build is at most 10 MB, and its text grows inside a JSON string. */
const MAX_MESSAGE_BYTES = 32 * 1024 ** 2;
const MAX_LOG_BYTES = 2 * 1024 ** 2;
/** An engine is ended by the system at once: past this something hangs, and nobody is left to see it. */
const STOP_MS = 5000;

const USAGE_ERROR = 2;

const machineOf = (maxEngines: ServeFlags['maxEngines']): Machine => ({
  logicalProcessors: availableParallelism(),
  freeBytes: freemem,
  // Not looked at. The engines run below normal priority, and --max-engines holds their number down.
  gameRunning: () => false,
  onGameChange: () => () => undefined,
  maxEngines: () => maxEngines,
});

/** The file alone: a client that never reads standard error would stop the server at a full pipe. */
const loggerTo = (path: string): HostLogger => {
  const append = appendTo(path, MAX_LOG_BYTES);
  return pino(
    { base: { pid: process.pid }, timestamp: stdTimeFunctions.isoTime },
    {
      write: (text: string) => {
        try {
          append(text);
        } catch {
          // A full disk loses the line and ends no answer.
        }
      },
    },
  );
};

/** Resolves when the client is gone: its end of the pipe closed, or the system asks this process to stop. */
const serveUntilGone = async (
  factory: Parameters<typeof serveStdio>[0],
  logger: HostLogger,
): Promise<void> => {
  const transport = new StdioServerTransport(process.stdin, process.stdout, {
    maxBufferSize: MAX_MESSAGE_BYTES,
  });
  const server = serveStdio(factory, {
    transport,
    maxSubscriptions: 0,
    onerror: (error) => {
      logger.warn({ err: error }, 'mcp.error');
    },
  });
  const { promise: gone, resolve } = Promise.withResolvers<undefined>();
  const { onclose } = transport;
  transport.onclose = () => {
    onclose?.();
    resolve(undefined);
  };
  process.once('SIGINT', resolve);
  process.once('SIGTERM', resolve);
  await gone;
  await server.close();
};

const serve = async (flags: ServeFlags): Promise<number> => {
  const { dataDir, buildsFolder, maxEngines } = flags;
  const folder = await holdFolder(dataDir, holdFile);
  if (!folder.ok) {
    process.stderr.write(`${PROGRAM}: ${folder.error}\n`);
    return 1;
  }
  const held = folder.value;
  const clock = createClock();
  const logger = loggerTo(join(held.dir, 'server.log'));
  const opened = await openPob({
    ...{ program: PROGRAM, binDir: import.meta.dirname, dataDir: held.dir, buildsFolder },
    ...{ clock, logger, machine: machineOf(maxEngines), doors: NO_DOORS },
    market: { port: NO_MARKET, site: '' },
    characterLoading: () => () => undefined,
    ...{ saveRules: SAVE_RULES, hiddenArguments: HIDDEN_ARGUMENTS },
  });
  logger.info({ folder: held.dir, ...(opened.ok ? {} : { off: opened.error }) }, 'started');
  const off = async (message: string): Promise<PobRunAnswer> =>
    Promise.resolve({ ok: false, code: 'off', message });
  const run = createRunner({
    ...{ logger, clock },
    run: opened.ok ? opened.value.pob.run : async () => off(opened.error),
    faultText: `The command failed inside this server. Run it again. If it fails again, the line pob.run-failed in ${join(held.dir, 'server.log')} names the cause.`,
  });
  const about = {
    name: PROGRAM,
    version: POB_MCP_VERSION,
    instructions: INSTRUCTIONS,
    asksNoSite: true,
  };
  await serveUntilGone(() => createToolServer({ ...about, commands: aloneCommands, run }), logger);
  const cancel = clock.setTimer(STOP_MS, () => {
    logger.error({}, 'stop-hangs');
    process.exit(1);
  });
  if (opened.ok) {
    await opened.value.pob.stop();
  }
  logger.info({}, 'stopped');
  await held.release();
  cancel();
  return 0;
};

const main = async (): Promise<number> => {
  // A client that closed its end of standard error reads no log any more: that ends nothing.
  process.stderr.on('error', () => undefined);
  const read = readFlags(process.argv.slice(2), process.env['LOCALAPPDATA']);
  if (!read.ok) {
    process.stderr.write(`${PROGRAM}: ${read.error}\n\n${HELP}`);
    return USAGE_ERROR;
  }
  const flags = read.value;
  if (flags.kind === 'serve') {
    return serve(flags);
  }
  process.stdout.write(flags.kind === 'help' ? HELP : `${POB_MCP_VERSION}\n`);
  return 0;
};

process.exitCode = await main();
