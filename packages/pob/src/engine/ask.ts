// One request of one caller on its way through a line (S40 R3, S41 R3, R32): what it may say, what it is answered, and `submit`, which waits for it.
import type { Game } from '@exile-workbench/contracts';
import type { EngineAnswer, EngineRequest, EngineValues } from './protocol.ts';

/** The request got no answer of PoB. `printed` = the last lines the process printed, oldest first. */
export type EngineLoss = {
  readonly ok: false;
  readonly code: 'engine-died' | 'engine-timeout' | 'off' | 'busy';
  readonly message: string;
  readonly printed: readonly string[];
};

export type EngineReply = EngineAnswer | EngineLoss;

/** The caller's `accept` does not take the answer, and the request was with another engine before. */
export type NotAccepted = {
  readonly ok: false;
  readonly code: 'not-accepted';
  readonly message: string;
  readonly printed: readonly string[];
};

type EngineValue = EngineValues[EngineRequest['op']];
/** Looks at an answer before the caller gets it: false = its engine is not to be trusted (S41 R3). */
type Accept = (value: EngineValue) => boolean;

export type AskOptions = {
  /** Aborted = the promise rejects at once with the signal's reason. A request PoB already works on is left to end. */
  readonly signal: AbortSignal;
  /** From the hand-over to an engine, its start included. Absent = 60 s. */
  readonly deadlineMs?: number;
  /** The id of the run this row belongs to. Absent = a single request, which goes before every waiting row (S41 R32). */
  readonly runId?: string;
};
/** With no `accept` every answer is taken, so the reply is never `NotAccepted`. */
export type Unchecked = AskOptions & { readonly accept?: never };
export type Submitted = AskOptions & { readonly accept?: Accept };

export const DEADLINE_MS = 60_000; // R3
/** Single requests of one game that wait, over all its engines (S40 R3). Each can hold a build of 10 MB. */
export const WAITING_MAX = 16;

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('aborted', { cause: signal.reason });

/** One request of one caller: waiting, at an engine, or answered. */
export class Ask {
  readonly request: EngineRequest;
  readonly deadlineMs: number;
  readonly runId: string | null;
  readonly #accept: Accept;
  readonly #reply = Promise.withResolvers<EngineReply | NotAccepted>();
  #spent: readonly ('died' | 'not-accepted')[] = [];
  #abandoned = false;

  constructor(request: EngineRequest, options: Submitted) {
    this.request = request;
    this.deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.runId = options.runId ?? null;
    this.#accept = options.accept ?? (() => true);
  }

  get reply(): Promise<EngineReply | NotAccepted> {
    return this.#reply.promise;
  }

  get abandoned(): boolean {
    return this.#abandoned;
  }

  /** False = another engine has to answer. A fault in the caller's own look goes to the caller. */
  accepts(value: EngineValue): boolean {
    if (this.#abandoned) {
      return true;
    }
    let taken = true;
    try {
      taken = this.#accept(value);
    } catch (e) {
      this.abandon(e instanceof Error ? e : new Error(String(e)));
    }
    return taken;
  }

  answer(reply: EngineReply | NotAccepted): void {
    this.#reply.resolve(reply);
  }

  lose(code: EngineLoss['code'], message: string, printed: readonly string[] = []): void {
    this.answer({ ok: false, code, message, printed });
  }

  refuseBusy(game: Game): void {
    this.lose(
      'busy',
      `${String(WAITING_MAX)} requests wait for the Path of Building of ${game} already`,
    );
  }

  abandon(reason: Error): void {
    this.#abandoned = true;
    this.#reply.reject(reason);
  }

  /** Notes an engine that was spent on this request with no answer, and answers what each one so far did. */
  spend(how: 'died' | 'not-accepted'): readonly ('died' | 'not-accepted')[] {
    this.#spent = [...this.#spent, how];
    return this.#spent;
  }
}

/** Where a request waits. `leave` comes for one whose caller went, wherever the request is by then. */
type Line = { readonly enter: (ask: Ask) => void; readonly leave: (ask: Ask) => void };

/** Puts a request in the line and waits for its answer, or for its caller to go. */
export async function submit(
  request: EngineRequest,
  options: Unchecked,
  line: Line,
): Promise<EngineReply>;
export async function submit(
  request: EngineRequest,
  options: Submitted,
  line: Line,
): Promise<EngineReply | NotAccepted>;
export async function submit(
  request: EngineRequest,
  options: Submitted,
  line: Line,
): Promise<EngineReply | NotAccepted> {
  const { signal } = options;
  if (signal.aborted) {
    throw abortReason(signal);
  }
  const ask = new Ask(request, options);
  const onAbort = (): void => {
    ask.abandon(abortReason(signal));
    line.leave(ask);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  line.enter(ask);
  try {
    return await ask.reply;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
