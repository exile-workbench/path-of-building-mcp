// Test kit of what a run may not reach: names every file node writes and counts every socket it makes, in the process that calls it.
// Test code only: nothing in the package imports it.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

/** 'on' stands once per engine: without it an empty list proves nothing. */
export type Seen = { readonly what: 'on' | 'write' | 'socket'; readonly detail: string };

const WRITERS = [
  ...['writeFile', 'appendFile', 'mkdir', 'mkdtemp', 'rename', 'rm', 'rmdir', 'unlink'],
  ...['copyFile', 'cp', 'symlink', 'link', 'truncate', 'createWriteStream', 'open'],
] as const;

/** These make the path they are given second. */
const MAKES_SECOND = ['rename', 'copyFile', 'cp', 'symlink', 'link'] as const;

// Node tells of each client, UDP and listening socket here, of TLS and `fetch` too.
const SOCKETS = [
  'net.client.socket',
  'udp.socket',
  'tracing:net.server.listen:asyncStart',
] as const;

type Callable = (...args: readonly unknown[]) => unknown;
const isCallable = (value: unknown): value is Callable => typeof value === 'function';

/** Puts `before` in front of a function of `owner`, and answers how to take it away. One that is not there is no door. */
const inFront = (
  owner: object,
  name: string,
  before: (args: readonly unknown[]) => void,
): (() => void) => {
  const original: unknown = Reflect.get(owner, name);
  if (!isCallable(original)) {
    return () => undefined;
  }
  Reflect.set(owner, name, function (this: unknown, ...args: readonly unknown[]): unknown {
    before(args);
    return Reflect.apply(original, this, args);
  });
  return () => {
    Reflect.set(owner, name, original);
  };
};

// `open(path)` and `open(path, 'r')` read. A flag as a number is told as a write: nothing here gives one.
const isRead = (name: string, [, flag]: readonly unknown[]): boolean =>
  name.startsWith('open') && (flag === undefined || flag === 'r' || typeof flag === 'function');

/** Tells each write and each socket of this process from now until the answered function is called. */
export const watchDoors = (tell: (seen: Seen) => void): (() => void) => {
  const onWrite = (owner: object, name: string): (() => void) =>
    inFront(owner, name, (args) => {
      if (!isRead(name, args)) {
        const path = MAKES_SECOND.some((each) => name.startsWith(each)) ? args[1] : args[0];
        tell({ what: 'write', detail: String(path) });
      }
    });
  const onSocket = (_: unknown, channel: string | symbol): void => {
    tell({ what: 'socket', detail: String(channel) });
  };
  const undo = WRITERS.flatMap((name) => [
    onWrite(fs, name),
    onWrite(fs, `${name}Sync`),
    onWrite(fs.promises, name),
  ]);
  syncBuiltinESMExports();
  for (const channel of SOCKETS) {
    subscribe(channel, onSocket);
  }
  return () => {
    for (const back of undo) {
      back();
    }
    syncBuiltinESMExports();
    for (const channel of SOCKETS) {
      unsubscribe(channel, onSocket);
    }
  };
};
