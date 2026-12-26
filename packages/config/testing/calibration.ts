// Machine calibration for the time warnings (TS-TEST-11, -19): a fixed CPU workload the gate times before the vitest leg, and the ceilings it scales. Time stays a warning: no number here fails a run.

import type { GameProbe } from './game-processes.ts';

/** The env var the gate passes to vitest: the calibration in whole milliseconds. */
export const CALIBRATION_ENV = 'EW_CALIBRATION_MS';

export type BudgetCeilings = { readonly unitMs: number; readonly moduleMs: number };
export type RunCeilings = { readonly affectedMs: number; readonly fullMs: number };

/** The ceilings with no calibration: a bare `vitest run`, or a calibration that failed. */
export const FIXED_CEILINGS: BudgetCeilings = Object.freeze({ unitMs: 1000, moduleMs: 5000 });
export const FIXED_RUN_CEILINGS: RunCeilings = Object.freeze({
  affectedMs: 60_000,
  fullMs: 120_000,
});

/**
 * Each ceiling is its factor times the calibration. Chosen so the workload's ~250 ms on the mains
 * machine (252 ms measured) gives about the fixed ceilings: 4 x 250 = 1000 unit, 20 x 250 = 5000
 * module, 240 x 250 = 60 s affected run, 480 x 250 = 120 s full run.
 */
const FACTORS = Object.freeze({ unit: 4, module: 20, affected: 240, full: 480 });

const ROUNDS = 225_000_000;

/** A fixed, deterministic CPU workload with no IO and no allocation: xorshift32 over ROUNDS steps. */
const calibrationWorkload = (): number => {
  let x = 2_463_534_242;
  for (let i = 0; i < ROUNDS; i += 1) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
  }
  return x >>> 0;
};

// The workload's result on every machine: a different one means the loop was not run as written.
const EXPECTED = 2_308_778_548;

/** Times the workload with `now` (ms). Throws when the result is wrong, so a broken loop never calibrates. */
export const measureCalibration = (now: () => number): number => {
  const start = now();
  const result = calibrationWorkload();
  const ms = now() - start;
  if (result !== EXPECTED) {
    throw new Error(`the calibration workload returned ${String(result)}, not ${String(EXPECTED)}`);
  }
  return Math.round(ms);
};

export type Calibrated<T> = { readonly ceilings: T; readonly note: string | undefined };

/** A usable calibration: a whole, positive, finite number of ms. Otherwise the reason it is not. */
export const calibrationProblem = (raw: string): string | undefined => {
  const ms = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(ms)) {
    return 'not a number';
  }
  if (!Number.isInteger(ms)) {
    return 'not a whole number of ms';
  }
  return ms >= 1 ? undefined : 'not above 0';
};

/** The per-file ceilings for `raw` (the env var's text). Unset = fixed and silent, unusable = fixed with the reason. */
export const fileCeilings = (raw: string | undefined): Calibrated<BudgetCeilings> => {
  if (raw === undefined) {
    return { ceilings: FIXED_CEILINGS, note: undefined };
  }
  const problem = calibrationProblem(raw);
  if (problem !== undefined) {
    return {
      ceilings: FIXED_CEILINGS,
      note: `budget: calibration "${raw}" unusable (${problem}), fixed ceilings unit ${String(FIXED_CEILINGS.unitMs)} ms, module ${String(FIXED_CEILINGS.moduleMs)} ms`,
    };
  }
  const ms = Number(raw);
  const ceilings = {
    unitMs: Math.round(FACTORS.unit * ms),
    moduleMs: Math.round(FACTORS.module * ms),
  };
  return {
    ceilings,
    note: `budget: calibration ${String(ms)} ms, ceilings unit ${String(ceilings.unitMs)} ms, module ${String(ceilings.moduleMs)} ms`,
  };
};

/** The calibration the FACTORS above were chosen at: the fixed ceilings' machine. */
const REFERENCE_MS = 250;
/** vitest's own defaults, which the repo's config keeps. */
const VITEST_TIMEOUTS = Object.freeze({ testMs: 5000, hookMs: 10_000 });
/** x4 keeps a hung test bounded at 20 s (hook 40 s), far inside the gate's 600 s leg timeout. */
export const TIMEOUT_FACTOR_CAP = 4;

export type TimeoutScale = {
  readonly factor: number;
  readonly testMs: number;
  readonly hookMs: number;
  readonly line: string;
};

/**
 * The floor while a game runs: the single-thread
 * calibration does not see the load the game adds to a parallel suite.
 */
const GAME_FACTOR_FLOOR = 3;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * The vitest leg's timeouts: the defaults times max(1, calibration / reference),
 * raised to x3 while a game runs, capped at x4. No usable calibration = x1 with a warning, a failed
 * game probe keeps the calibration factor with a warning. `crowd`: how much slower the caller's own workers make each
 * other, which the calibration, taken alone, does not see.
 */
export const timeoutScale = (
  calibrationMs: number | undefined,
  game?: GameProbe,
  crowd = 1,
): TimeoutScale => {
  const usable = calibrationMs !== undefined && Number.isFinite(calibrationMs) && calibrationMs > 0;
  const measured = usable ? calibrationMs / REFERENCE_MS : 1;
  const ratio = Math.max(1, measured) * crowd;
  const running = game?.ok === true ? game.names : [];
  const floor = running.length > 0 ? GAME_FACTOR_FLOOR : 1;
  const capped = ratio > TIMEOUT_FACTOR_CAP;
  const factor = round2(Math.min(TIMEOUT_FACTOR_CAP, Math.max(floor, ratio)));
  const testMs = Math.round(VITEST_TIMEOUTS.testMs * factor);
  const hookMs = Math.round(VITEST_TIMEOUTS.hookMs * factor);
  // One line from parts: every note and warning that applies, in every combination, one number format.
  const parts = [
    running.length > 0 ? `game running: ${running.join(', ')}` : undefined,
    capped
      ? `calibration ${String(calibrationMs)} ms is x${String(round2(measured))} the reference`
      : undefined,
    `test ${String(testMs)} ms, hook ${String(hookMs)} ms`,
    crowd > 1 ? `x${String(crowd)} for its own workers` : undefined,
    usable ? undefined : 'warning: no usable calibration',
    game?.ok === false ? `warning: game probe failed: ${game.why}` : undefined,
  ].filter((p) => p !== undefined);
  const line = `timeouts x${String(factor)}${capped ? ' capped' : ''} (${parts.join('; ')})`;
  return { factor, testMs, hookMs, line };
};

/** The gate's kill of one leg (scripts/gate.mjs): a leg past it loses every file's result of that run. */
export const LEG_TIMEOUT_MS = 600_000;
/**
 * The most a loadScaledMs bound may be, a minute under the leg timeout: a hung test then fails by its own timeout and
 * the leg keeps the other files' results (a 240 s bound at x4 would be 960 s). A written bound over it is held to it.
 */
export const LOAD_BOUND_MAX_MS = 540_000;

/** The env var the gate passes to its main vitest run: `timeoutScale(...).factor`, the one load factor. */
export const TIMEOUT_FACTOR_ENV = 'EW_TIMEOUT_FACTOR';
/** `real` = the contract run of PoB's e2e files: no recorded answer is read (packages/pob/test/answer-book.testkit.ts). */
export const POB_ENGINE_ENV = 'EW_POB_ENGINE';

/** What the gate or a leg hands the vitest process, as its text: the one environment read of the test helpers. */
export const gateText = (
  name: typeof CALIBRATION_ENV | typeof TIMEOUT_FACTOR_ENV | typeof POB_ENGINE_ENV,
): string | undefined =>
  // eslint-disable-next-line no-restricted-properties -- the gate's numbers reach the vitest process only through its environment
  process.env[name];

/**
 * A test's wall-time bound (a real-process wait, a hang guard) times the gate's load factor, so a loaded
 * machine stretches the tolerance with vitest's own timeouts. Outside the gate, or with an unusable
 * factor, the bound stays as written (x1); never shrunk, never past TIMEOUT_FACTOR_CAP nor LOAD_BOUND_MAX_MS. The gate sets the
 * factor and the calibration together: a factor alone (a stray shell variable) is x1. Never a promised bound:
 * such a number is asserted unscaled.
 */
export const loadScaledMs = (
  ms: number,
  factorText: string | undefined = gateText(TIMEOUT_FACTOR_ENV),
  calibrationText: string | undefined = gateText(CALIBRATION_ENV),
): number => {
  const fromGate = calibrationText !== undefined && calibrationText.trim() !== '';
  const factor =
    !fromGate || factorText === undefined || factorText.trim() === '' ? 1 : Number(factorText);
  const usable = Number.isFinite(factor) && factor >= 1;
  return Math.min(
    LOAD_BOUND_MAX_MS,
    Math.round(ms * (usable ? Math.min(factor, TIMEOUT_FACTOR_CAP) : 1)),
  );
};

/** The gate's run ceilings for a calibration in ms, or the fixed ones when there is none. */
export const runCeilings = (calibrationMs: number | undefined): RunCeilings =>
  calibrationMs === undefined
    ? FIXED_RUN_CEILINGS
    : {
        affectedMs: Math.round(FACTORS.affected * calibrationMs),
        fullMs: Math.round(FACTORS.full * calibrationMs),
      };
