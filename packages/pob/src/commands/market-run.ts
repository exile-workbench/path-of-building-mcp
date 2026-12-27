// How the held runs of the market are told: what a run stands at while it goes on, and a market that refused as the refusal of the command.
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { MarketRefusal } from '../market/port.ts';
import { wantsLogin } from '../market/repairs.ts';
import type { Hold } from '../market/outfit/rules.ts';
import { waitText, type MarketWait } from '../market/waits.ts';
import type { HeldRun, Runs } from '../runs/runs.ts';
import { emptyAnswer, isOwn, queuedText } from './held-run.ts';

type Ask = Parameters<Runs['start']>[0];
export type Context = Parameters<Ask['work']>[0];

const MAX_HOLDS = 20;

/** The floors of the caller by the names of outputs. */
export const HoldsSchema: z.ZodType<readonly Hold[]> = z
  .array(
    z.strictObject({
      stat: z
        .string()
        .min(1)
        .max(200)
        .describe("An output by Path of Building's name, as `stats` prints it"),
      least: z.number().describe('The least it may be with the new items on'),
    }),
  )
  .min(1)
  .max(MAX_HOLDS);

/** From the start of the work, the waits for the bank and the weighing included. */
export const MARKET_LIMIT: Ask['limit'] = { ms: 900_000, from: 'start' } as const;

type MarketHead<Ready> = {
  /** All that is ready, in place of what was told before. */
  readonly ready: Ready | null;
  /** The wait for the bank that goes on. */
  readonly wait: MarketWait | null;
};

type Teller<Ready> = {
  readonly ready: (ready: Ready) => void;
  readonly wait: (wait: MarketWait | null) => void;
};

/** A run has one head: what is ready and the wait are each told alone. */
export const headTeller = <Ready>(open: Context['open']): Teller<Ready> => {
  let head: MarketHead<Ready> = { ready: null, wait: null };
  const tell = (more: Partial<MarketHead<Ready>>): void => {
    head = { ...head, ...more };
    open(head);
  };
  return {
    ready: (ready) => {
      tell({ ready });
    },
    wait: (wait) => {
      tell({ wait });
    },
  };
};

/** What a command told by its own teller. */
export const marketHead = <Ready>({ head }: HeldRun): MarketHead<Ready> =>
  head === null
    ? { ready: null, wait: null }
    : z.custom<MarketHead<Ready>>(isOwn, 'a head').parse(head);

/** Where a run stands that waits or still works, and how the rest is had. */
export const standsText = (run: HeldRun, wait: MarketWait | null, nowMonoMs: number): string => {
  const { runId, steps } = run;
  const waits = queuedText(run);
  if (waits !== null) {
    return waits;
  }
  const step = steps.at(-1) ?? 'the start';
  const at = wait === null ? step : `${step}, ${waitText(wait, nowMonoMs)}`;
  return `NOT FINISHED. It stands at: ${at}. The work goes on: \`run\` with \`run_id\` ${runId} answers the rest, with \`cancel\` true it ends it`;
};

/** The answer of a run that has nothing to show yet, or never will. */
export const nothingReady = (run: HeldRun, stands: string): ReturnType<typeof emptyAnswer> =>
  run.endedBy !== null || run.behind !== undefined
    ? emptyAnswer(run, 'rows')
    : {
        ok: true,
        value: {
          text: `${stands}\nNothing is ready to show yet`,
          data: { run_id: run.runId, command: run.command, state: run.state, steps: run.steps },
        },
      };

const HINTS = {
  'part-off': 'no waiting ends it: that part of the daemon has to be switched on first',
  'no-league': 'no waiting ends it: the league of this game has to be set first',
  bank: null,
  ggg: null,
  other: null,
} as const satisfies Readonly<Record<MarketRefusal['kind'], string | null>>;

/** The site lets only an account sort by weights: without one it refuses any such search, and says so in these words. */
export const LOGIN_HINT =
  'the trade site allows this search only to an account, and the login the daemon holds is missing or expired. The player logs in again: the overlay icon in the tray, Configure Exile Workbench, Trade session, Log in';

/** `what` says what was not done. */
export const marketRefused = (
  what: string,
  { text, kind, retryAfterS }: MarketRefusal,
): Refusal => {
  const ends = wantsLogin(text) ? LOGIN_HINT : HINTS[kind];
  const hint = retryAfterS === null ? ends : `ask again in ${String(retryAfterS)} s`;
  return {
    code: 'market-refused',
    message: `${what}: ${text}.`,
    ...(hint === null ? {} : { hint }),
  };
};
