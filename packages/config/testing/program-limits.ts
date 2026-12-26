// Every bound on the start, the answer and the end of a browser or an Electron of a test, by this run's measured load. Exports PROGRAM_MS.
import { loadScaledMs } from './calibration.ts';

export const PROGRAM_MS = Object.freeze({
  /** The overlay: from its start to the state a test waits for. */
  overlayStart: loadScaledMs(60_000),
  /** A login window: from its start to a page that is there. */
  windowStart: loadScaledMs(20_000),
  /** A browser: from its start to its DevTools port. */
  browserStart: loadScaledMs(20_000),
  pageLoad: loadScaledMs(15_000),
  /** The extension's service worker. */
  worker: loadScaledMs(15_000),
  /** One read of a page that is there. */
  answer: loadScaledMs(3000),
  /** The program's own close, or the call that kills it. */
  close: loadScaledMs(5000),
  /** One look at the processes of the machine. */
  query: loadScaledMs(10_000),
  /** From the kill to the end of the process. */
  gone: loadScaledMs(20_000),
  /** A hook that ends a program and removes its folder: all of the above together. */
  cleanup: loadScaledMs(60_000),
});
