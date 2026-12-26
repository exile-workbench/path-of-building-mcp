// @exile-workbench/config/testing: spawnTracked for every child a test starts and endTracked for one it gives up on, readFixture for every fixture a test reads, tempFolder for a folder of its own, bundleReader for a built core bundle's data, loopbackFetch for every request to a server it started, listenLoopback and closeServer for that server, loadScaledMs for every wall-time bound on real work, fakeClock and flush for every hand-driven clock, the temp browser profile helpers of the e2e drivers, testDaemonDist for the built daemon, PROGRAM_MS for every bound on a browser or an Electron, slotPerTest and slotPerFile for a program of which a run holds only so many at once.
export {
  /** @public the Hub's browser driver uses it, outside knip's view. */
  endTrackedBrowser,
  killByProfile,
  profilePids,
  removeProfile,
  sweepStaleProfiles,
} from './browser-profiles.ts';
export { endTracked, spawnTracked } from './children.ts';
export {
  /** @public the overlay's home cleanup uses them, outside knip's view. */
  isRunning,
} from './end-process.ts';
export type { Ending } from './end-process.ts';
export type { TrackedSpawnOptions } from './children.ts';
export { gateText, loadScaledMs, POB_ENGINE_ENV } from './calibration.ts';
export { testDaemonDist } from './daemon-dist.ts';
export { fakeClock, flush } from './fake-clock.ts';
export type { FakeClock } from './fake-clock.ts';
export {
  bundleReader,
  /** @public the overlay's test harness uses it, outside knip's view. */
  insideRoot,
  readFixture,
  tempFolder,
} from './fixtures.ts';
export { gameProcesses } from './game-processes.ts';
export { LOOPBACK_TIMEOUT_MS, loopbackFetch } from './loopback.ts';
export { closeServer, listenLoopback } from './loopback-server.ts';
export { PROGRAM_MS } from './program-limits.ts';
export { testRunId } from './run-id.ts';
export { slotPerFile, slotPerTest } from './run-slots.ts';
