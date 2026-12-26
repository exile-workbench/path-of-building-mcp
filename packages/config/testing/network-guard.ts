// Vitest setup file: refuses every TCP or TLS connect beyond loopback (TS-TEST-3), so no test reaches the network.
import { Socket } from 'node:net';

const GUARD = Symbol.for('exile-workbench.network-guard');
const LOOPBACK_NAMES = ['localhost', '::1', '[::1]'] as const;

type ConnectTarget = { readonly host: string | undefined; readonly path: string | undefined };

const isLoopback = (host: string): boolean =>
  LOOPBACK_NAMES.some((name) => name === host.toLowerCase()) ||
  /^127(\.\d{1,3}){3}$/.test(host) ||
  /^::ffff:127(\.\d{1,3}){3}$/i.test(host);

// net.connect hands socket.connect one normalized array [options, callback]. A direct call passes
// (options, cb), (port, host, cb) or (path, cb).
const targetOf = (args: readonly unknown[]): ConnectTarget => {
  const first: unknown = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === 'string') {
    return { host: undefined, path: first };
  }
  if (typeof first === 'number') {
    return { host: typeof args[1] === 'string' ? args[1] : undefined, path: undefined };
  }
  if (typeof first === 'object' && first !== null) {
    const host: unknown = Reflect.get(first, 'host');
    const path: unknown = Reflect.get(first, 'path');
    return {
      host: typeof host === 'string' ? host : undefined,
      path: typeof path === 'string' ? path : undefined,
    };
  }
  return { host: undefined, path: undefined };
};

const refusal = (target: ConnectTarget): string | undefined => {
  if (target.path !== undefined) {
    return undefined; // a local pipe or socket file
  }
  const host = target.host ?? 'localhost';
  return isLoopback(host)
    ? undefined
    : `network guard: a test tried to connect to ${host}. Tests reach loopback only (TS-TEST-3). Fix: use a recorded fixture through readFixture, or a server on 127.0.0.1 port 0.`;
};

const installNetworkGuard = (): void => {
  const proto: object = Socket.prototype;
  if (Reflect.get(proto, GUARD) === true) {
    return; // one install per worker process: a second wrap would stack
  }
  const original: unknown = Reflect.get(proto, 'connect');
  if (typeof original !== 'function') {
    throw new Error(
      'network guard: net.Socket.prototype.connect is not a function, the guard cannot install',
    );
  }
  const guarded = function (this: Socket, ...args: unknown[]): unknown {
    const message = refusal(targetOf(args));
    if (message !== undefined) {
      throw new Error(message);
    }
    return Reflect.apply(original, this, args);
  };
  Reflect.set(proto, 'connect', guarded);
  Reflect.set(proto, GUARD, true);
};

installNetworkGuard();
