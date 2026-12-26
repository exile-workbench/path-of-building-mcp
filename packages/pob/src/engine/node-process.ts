// Adapter of `child_process.fork` onto the engine's start port (S40 R1, D-S40-4): one windowless node process per PoB, messages by structured clone.
import { fork, type ChildProcess, type ForkOptions } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { StartEngine } from './place.ts';
import type { FromEngine } from './protocol.ts';

/** The shape of `fork` the adapter calls: a test hands a recorder. */
export type ForkFn = (file: string, args: readonly string[], options: ForkOptions) => ChildProcess;

/**
 * `detached: false` leaves the child in libuv's job that ends with this process (S10 R6b): `fork` is `spawn` with an
 * IPC channel. `execArgv: []` keeps the daemon's own node flags, an inspector port for one, out of the child.
 */
const forkOptions = (): ForkOptions => ({
  windowsHide: true,
  detached: false,
  serialization: 'advanced',
  execArgv: [],
  stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
});

// The envelope alone: what is inside comes from our own child, built with this file.
const isFromEngine = (message: unknown): message is FromEngine => {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  if ('ready' in message) {
    return message.ready === true;
  }
  return (
    'id' in message &&
    typeof message.id === 'number' &&
    'answer' in message &&
    typeof message.answer === 'object' &&
    message.answer !== null &&
    'ok' in message.answer &&
    typeof message.answer.ok === 'boolean'
  );
};

/** `childFile` is the engine child's entry. It gets the PoB folder as its first argument. */
export const createNodeStart =
  (childFile: string, forkFn: ForkFn = fork): StartEngine =>
  (dir, events) => {
    const child = forkFn(childFile, [dir], forkOptions());
    child.on('error', events.onError);
    const readLines = (stream: Readable | null): void => {
      if (stream !== null) {
        // The reader hands on its stream's error: with no listener that would end the daemon.
        createInterface({ input: stream }).on('line', events.onPrinted).on('error', events.onError);
      }
    };
    readLines(child.stdout);
    readLines(child.stderr);
    child.on('message', (message: unknown) => {
      if (isFromEngine(message)) {
        events.onMessage(message);
      } else {
        events.onError(new Error('the engine sent a message that is none of the protocol'));
      }
    });
    // `close` follows `exit` once the last message and the last line are read, so neither comes after it.
    child.on('close', events.onExit);
    return {
      send: (message) => {
        // A channel that is closed already: the exit, or else the deadline, answers the request.
        child.send(message, (error) => {
          if (error !== null) {
            events.onError(error);
          }
        });
      },
      // TerminateProcess on Windows: it ends a child that is blocked inside PoB too.
      kill: () => {
        child.kill();
      },
    };
  };
