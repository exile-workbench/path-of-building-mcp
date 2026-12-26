// Vitest setup file (TS-TEST-22): in a `// @layer unit` test file, a real timer, a child process, a socket connect or a disk write throws a named error. Other layers are untouched.
// eslint-disable-next-line no-restricted-imports -- the guard wraps child_process itself
import childProcess from 'node:child_process';
// eslint-disable-next-line no-restricted-imports -- the guard wraps the fs writes itself and reads the test file's header
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
// eslint-disable-next-line no-restricted-imports -- the guard wraps the datagram socket itself
import dgram from 'node:dgram';
// eslint-disable-next-line no-restricted-imports -- the guard wraps the socket connect and the server listen itself
import { Server, Socket } from 'node:net';
import timers from 'node:timers';
import timersPromises from 'node:timers/promises';
import { promisify } from 'node:util';
import workerThreads from 'node:worker_threads';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { readLayer } from './budget-reporter.ts';

const TIMERS = ['setTimeout', 'setInterval', 'setImmediate'] as const;
const CHILD_CALLS = [
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
] as const;
const FS_WRITES = [
  'writeFile',
  'appendFile',
  'mkdir',
  'mkdtemp',
  'rm',
  'rmdir',
  'unlink',
  'rename',
  'copyFile',
  'cp',
  'truncate',
  'symlink',
  'link',
  'mkdtempDisposable',
  'utimes',
  'futimes',
  'lutimes',
  'chmod',
  'fchmod',
  'lchmod',
  'chown',
  'fchown',
  'lchown',
] as const;

// One state per worker process, shared by every evaluation of this file: the wraps go on once, and
// `open` lets vitest's own probe through (vi's fake timers call the global setTimeout once when built).
// `refused` lists what the guard refused in the running test (code under test may catch the error).
type GuardState = { installed: boolean; open: boolean; refused: string[] };
const GUARD = Symbol.for('exile-workbench.unit-layer-guard');
const isGuardState = (v: unknown): v is GuardState =>
  typeof v === 'object' && v !== null && 'installed' in v && 'open' in v && 'refused' in v;
const stateOf = (): GuardState => {
  const known: unknown = Reflect.get(globalThis, GUARD);
  if (isGuardState(known)) {
    return known;
  }
  const fresh: GuardState = { installed: false, open: false, refused: [] };
  Reflect.set(globalThis, GUARD, fresh);
  return fresh;
};
const state = stateOf();

// eslint-disable-next-line no-restricted-syntax -- one layer per test file path, read once per evaluation
const layers = new Map<string, boolean>();

/** True when the test file running now carries `// @layer unit`. Outside a test file: false. */
const inUnitFile = (): boolean => {
  const path = expect.getState().testPath;
  if (state.open || path === undefined) {
    return false;
  }
  const known = layers.get(path);
  if (known !== undefined) {
    return known;
  }
  const unit = readLayer(fs.readFileSync(path, 'utf8')) === 'unit';
  layers.set(path, unit);
  return unit;
};

const TOUCHED = 'unit-layer test touched';
const FIX = 'Fix: pass a fake through deps, or relabel the file @layer module';
const unitLayerError = (what: string): Error => new Error(`${TOUCHED} ${what}. ${FIX}`);

type What = (args: readonly unknown[]) => string | undefined;
type Callable = (...args: unknown[]) => unknown;
const isCallable = (v: unknown): v is Callable => typeof v === 'function';

const check = (what: What, args: readonly unknown[]): void => {
  const touched = inUnitFile() ? what(args) : undefined;
  if (touched !== undefined) {
    state.refused.push(touched);
    throw unitLayerError(touched);
  }
};

/**
 * A function whose call and `new` check first, then run `original`. It carries every own property
 * and symbol of the original (name, length, statics, prototype) and its prototype chain, and
 * `util.promisify.custom` guarded the same way: promisify(setTimeout) or promisify(execFile) keeps its
 * result shape and its guard. (A Proxy cannot: execFile's custom is a read-only, non-configurable slot.)
 */
const guardFunction = (original: Callable, what: What): Callable => {
  const guarded = function (this: unknown, ...args: unknown[]): unknown {
    check(what, args);
    // TS types new.target in a plain function as undefined: read it as unknown.
    const newTarget: unknown = new.target;
    return isCallable(newTarget)
      ? Reflect.construct(original, args, newTarget)
      : Reflect.apply(original, this, args);
  };
  const parent: unknown = Object.getPrototypeOf(original);
  // An async generator function's prototype is an object, not a function (timers/promises setInterval): keep it.
  Object.setPrototypeOf(
    guarded,
    typeof parent === 'object' || isCallable(parent)
      ? (parent ?? Function.prototype)
      : Function.prototype,
  );
  for (const key of Reflect.ownKeys(original)) {
    const descriptor = Object.getOwnPropertyDescriptor(original, key);
    // The global timers hold their custom behind a getter: read it through, whatever the slot kind.
    const custom: unknown = key === promisify.custom ? Reflect.get(original, key) : undefined;
    if (descriptor !== undefined) {
      Object.defineProperty(
        guarded,
        key,
        isCallable(custom)
          ? { value: guardFunction(custom, what), enumerable: descriptor.enumerable === true }
          : descriptor,
      );
    }
  }
  return guarded;
};

/** Wraps `owner[name]`: in a unit file a call or `new` throws naming `what(args)`, elsewhere it runs as before. */
const wrap = (owner: object, name: string, what: What): void => {
  const original: unknown = Reflect.get(owner, name);
  if (!isCallable(original)) {
    return; // an fs function this Node lacks
  }
  Reflect.set(owner, name, guardFunction(original, what));
};

// open(path, flags): a write is any flag other than the read-only "r", "rs", "sr", or a numeric flag with a write bit.
const READ_FLAGS: readonly unknown[] = [undefined, 'r', 'rs', 'sr'] as const;
const WRITE_BITS =
  fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC;
const opensForWrite = (flags: unknown): boolean => {
  if (typeof flags === 'number') {
    return (flags & WRITE_BITS) !== 0;
  }
  return typeof flags !== 'function' && !READ_FLAGS.includes(flags); // open(path, callback) reads
};

const always = (what: string) => (): string => what;
const forWrite =
  (what: string) =>
  (args: readonly unknown[]): string | undefined =>
    opensForWrite(args[1]) ? `${what} for write` : undefined;

const installUnitLayerGuard = (): void => {
  for (const name of TIMERS) {
    wrap(globalThis, name, always(`the real ${name}`));
    // The module forms are their own functions, a named import passes the global wrap.
    wrap(timers, name, always(`node:timers.${name}`));
    wrap(timersPromises, name, always(`node:timers/promises.${name}`));
  }
  wrap(timersPromises.scheduler, 'wait', always('node:timers/promises.scheduler.wait'));
  wrap(timersPromises.scheduler, 'yield', always('node:timers/promises.scheduler.yield'));
  for (const name of CHILD_CALLS) {
    wrap(childProcess, name, always(`child_process.${name}`));
  }
  for (const name of FS_WRITES) {
    wrap(fs, name, always(`fs.${name}`));
    wrap(fs, `${name}Sync`, always(`fs.${name}Sync`));
    wrap(fs.promises, name, always(`fs.promises.${name}`));
  }
  wrap(fs, 'createWriteStream', always('fs.createWriteStream'));
  wrap(fs, 'open', forWrite('fs.open'));
  wrap(fs, 'openSync', forWrite('fs.openSync'));
  wrap(fs.promises, 'open', forWrite('fs.promises.open'));
  wrap(childProcess.ChildProcess.prototype, 'spawn', always('child_process.ChildProcess.spawn'));
  wrap(workerThreads, 'Worker', always('worker_threads.Worker'));
  wrap(Socket.prototype, 'connect', always('a socket connect'));
  // http, https and http2 servers listen through net.Server.
  wrap(Server.prototype, 'listen', always('a server listen'));
  for (const name of ['bind', 'send', 'connect'] as const) {
    wrap(dgram.Socket.prototype, name, always(`a dgram socket ${name}`));
  }
  wrap(AbortSignal, 'timeout', always('AbortSignal.timeout'));
  // Deliberately unguarded: process.binding and internal bindings reach the raw handles. A test that
  // goes there evades on purpose. Also not covered (TS-TEST-22 limits): vi.waitFor's own timers, Atomics.wait.
  // ESM named imports of node:fs, node:child_process and node:timers(/promises) read the wrapped functions only after a sync.
  syncBuiltinESMExports();
  state.installed = true;
};

// vi builds its fake timers on first use and probes the global setTimeout then: build them while open.
state.open = true;
try {
  vi.isFakeTimers();
} finally {
  state.open = false;
}
if (!state.installed) {
  installUnitLayerGuard();
}

// Code under test may catch the guard's error (the store writer's loop logs it) and the test then fails
// later, often by its timeout. That failure names the refusal, unless the test already failed with the guard's own error.
beforeEach(() => {
  state.refused.length = 0;
});
afterEach(({ task }) => {
  const [first] = state.refused.splice(0);
  const reported = (task.result?.errors ?? []).some((e) => e.message.includes(TOUCHED));
  if (first !== undefined && task.result?.state === 'fail' && !reported) {
    throw new Error(`${TOUCHED} ${first} and the code under test caught the error. ${FIX}`);
  }
});
