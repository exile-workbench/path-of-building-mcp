// The entry of an engine process (S40 R1, D-S40-4): argument 1 is a PoB checkout, each further one a Lua file to load after the engine's own. Over IPC with structured clone it says `ready` once, then answers one `ToEngine` after another.
import { readdirSync, readFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { basename, join } from 'node:path';
import { ordinal } from '../builds/build-id.ts';
import { decodeAnswer } from './decode.ts';
import { bootFile, openLua, type LuaHost } from './lua-host.ts';
import { toLua } from './lua-literal.ts';
import type { EngineAnswer, EngineRequest, FromEngine, ToEngine } from './protocol.ts';

/** In this order: each one reads the ones before it. They hold the open lists every other file of the folder adds to. */
const FIRST = [
  'encode.lua',
  'held.lua',
  'changes.lua',
  'quest-rewards.lua',
  'lost.lua',
  'squire.lua',
  'facts.lua',
  'notes.lua',
  'serve.lua',
  'list.lua',
] as const;

const ownFiles = (): readonly string[] => {
  const dir = join(import.meta.dirname, 'lua');
  const loaded = new Set<string>([basename(bootFile()), ...FIRST]);
  // By name: every engine loads them in one order.
  const others = readdirSync(dir)
    .filter((name) => name.endsWith('.lua') && !loaded.has(name))
    .toSorted(ordinal);
  return [...FIRST, ...others].map((name) => join(dir, name));
};

const started = (pob: string, added: readonly string[]): LuaHost => {
  const host = openLua(pob);
  for (const file of [bootFile(), ...ownFiles(), ...added]) {
    host.run(readFileSync(file), basename(file));
  }
  return host;
};

// serve.lua answers its own errors: this one broke outside it, so no printed line is at hand.
const bug = (error: unknown): EngineAnswer => ({
  ok: false,
  code: 'bug',
  message: error instanceof Error ? error.message : String(error),
  printed: [],
});

const answerer = (
  pob: string,
  added: readonly string[],
): ((request: EngineRequest) => EngineAnswer) => {
  const host = started(pob, added);
  const serve = Buffer.from('return require("ew.serve").answer()');
  return (request) => {
    const { xml, ...rest } = 'xml' in request ? request : { ...request, xml: '' };
    try {
      host.setGlobal('EW_XML', Buffer.from(xml));
      host.setGlobal('EW_REQUEST', Buffer.from(toLua(rest)));
      return decodeAnswer(request.op, host.run(serve, 'answer'));
    } catch (error) {
      return bug(error);
    }
  };
};

const say = (message: FromEngine): void => {
  if (process.send === undefined) {
    throw new Error('an engine talks over IPC: start it with fork');
  }
  process.send(message);
};

const main = ([pob, ...added]: readonly string[]): 0 => {
  if (pob === undefined) {
    throw new Error('an engine needs the folder of a PoB checkout as its first argument');
  }
  // The user's game goes first (S41 R33).
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  const answer = answerer(pob, added);
  process.on('message', ({ id, request }: ToEngine) => {
    // On Windows the resident set is the working set (S41 R4).
    say({ id, answer: answer(request), workingSetBytes: process.memoryUsage.rss() });
  });
  say({ ready: true });
  return 0;
};

process.exitCode = main(process.argv.slice(2));
