// The Hub bus client's socket-agnostic core (S14 HS4, R24; moved by S21 R16): auth frame first, live after hello, equal-jitter backoff to 30000 ms, no socket while hidden, a resync on every hello and every seq jump. No Vue, DOM, Node or socket library: the Hub page and overlay main adapt their own socket to SocketLike and read the state through a callback.
import { parseJsonText } from '../json.ts';
import { BusFrameSchema, type BusFrame } from './bus.ts';

/** The part of a WebSocket the client uses. */
export type SocketLike = {
  send: (text: string) => void;
  close: () => void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
};

export type BusClientDeps = {
  readonly url: string;
  readonly token: () => string | null;
  readonly open: (url: string) => SocketLike;
  readonly setTimer: (run: () => void, ms: number) => number;
  readonly clearTimer: (id: number) => void;
  readonly hidden: () => boolean;
  readonly random: () => number;
};

export type BusState = 'live' | 'reconnecting';

export type BusConnection = {
  readonly start: () => void;
  readonly stop: () => void;
  /** Call on every visibilitychange: hidden closes the socket, shown connects at once. */
  readonly visibility: () => void;
  readonly on: (kind: string, handler: (frame: BusFrame) => void) => () => void;
  readonly onResync: (read: () => void) => () => void;
};

const BASE_MS = 1000;
const CAP_MS = 30000;

/** The retry delay for `attempt`: base/2 + random * base/2, base = min(1000 * 2^attempt, 30000). */
export const backoffMs = (attempt: number, random: number): number => {
  const base = Math.min(BASE_MS * 2 ** attempt, CAP_MS);
  return base / 2 + random * (base / 2);
};

// Calls each listener, a throwing one never stopping the next.
const each = <A>(listeners: Iterable<(arg: A) => void>, arg: A): void => {
  for (const listener of [...listeners]) {
    try {
      listener(arg);
    } catch {
      // A screen's handler failed: the others still run (R24).
    }
  }
};

type Listeners = Pick<BusConnection, 'on' | 'onResync'> & {
  readonly resync: () => void;
  readonly dispatch: (kind: string, frame: BusFrame) => void;
};

// Observer: the per-kind frame handlers and the resync readers.
const createListeners = (): Listeners => {
  const handlers = new Map<string, Set<(frame: BusFrame) => void>>();
  const resyncs = new Set<() => void>();
  return {
    resync: () => {
      each(resyncs, undefined);
    },
    dispatch: (kind, frame) => {
      each(handlers.get(kind) ?? [], frame);
    },
    on: (kind, handler) => {
      const set = handlers.get(kind) ?? new Set();
      set.add(handler);
      handlers.set(kind, set);
      return () => {
        set.delete(handler);
      };
    },
    onResync: (read) => {
      resyncs.add(read);
      return () => {
        resyncs.delete(read);
      };
    },
  };
};

// One socket message: a hello goes live and resyncs, a seq jump resyncs, any other frame reaches its kind's handlers.
const createReceiver = (listeners: Listeners, onHello: () => void): ((data: unknown) => void) => {
  let seq: number | null = null;
  return (data) => {
    const text = typeof data === 'string' ? parseJsonText(data) : null;
    const frame = text?.ok === true ? BusFrameSchema.safeParse(text.value) : null;
    if (frame?.success !== true) {
      return;
    }
    const value = frame.data;
    if (value.type === 'hello') {
      onHello();
      seq = value.seq;
      listeners.resync();
      return;
    }
    const gap = seq !== null && value.seq > seq + 1;
    seq = value.seq;
    if (gap) {
      listeners.resync();
    }
    listeners.dispatch(value.kind, value);
  };
};

// The one pending reconnect timer.
const createRetry = (
  deps: BusClientDeps,
): { readonly schedule: (run: () => void, ms: number) => void; readonly clear: () => void } => {
  let id: number | undefined;
  return {
    schedule: (run, ms) => {
      id = deps.setTimer(() => {
        id = undefined;
        run();
      }, ms);
    },
    clear: () => {
      if (id !== undefined) {
        deps.clearTimer(id);
        id = undefined;
      }
    },
  };
};

// A new socket that sends the auth frame on open and hands each message to `receive`.
const openSocket = (deps: BusClientDeps, receive: (data: unknown) => void): SocketLike => {
  const socket = deps.open(deps.url);
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'auth', token: deps.token() ?? '' }));
  };
  socket.onmessage = (event) => {
    receive(event.data);
  };
  return socket;
};

// The socket's lifecycle: connect when started and shown, back off after a close, drop on hide or stop.
const createConnection = (
  deps: BusClientDeps,
  listeners: Listeners,
  setState: (next: BusState) => void,
): Pick<BusConnection, 'start' | 'stop' | 'visibility'> => {
  let current: SocketLike | null = null;
  let attempt = 0;
  let started = false;
  const retry = createRetry(deps);
  const receive = createReceiver(listeners, () => {
    setState('live');
    attempt = 0;
  });

  const connect = (): void => {
    if (!started || current !== null || deps.hidden()) {
      return;
    }
    retry.clear();
    const socket = openSocket(deps, receive);
    current = socket;
    socket.onclose = () => {
      if (current !== socket) {
        return;
      }
      current = null;
      setState('reconnecting');
      if (!started || deps.hidden()) {
        return;
      }
      const delay = backoffMs(attempt, deps.random());
      attempt += 1;
      retry.schedule(connect, delay);
    };
  };

  const drop = (): void => {
    retry.clear();
    const socket = current;
    current = null;
    setState('reconnecting');
    socket?.close();
  };

  return {
    start: () => {
      started = true;
      connect();
    },
    stop: () => {
      started = false;
      drop();
    },
    visibility: () => {
      if (deps.hidden()) {
        drop();
      } else {
        connect();
      }
    },
  };
};

/** The bus client over `deps`' socket and timers; `onState` hears every state change (the Hub wraps it in a ref). */
export const createBusConnection = (
  deps: BusClientDeps,
  onState: (state: BusState) => void,
): BusConnection => {
  const listeners = createListeners();
  return {
    ...createConnection(deps, listeners, onState),
    on: listeners.on,
    onResync: listeners.onResync,
  };
};
