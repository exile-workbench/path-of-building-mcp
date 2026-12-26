// Temp browser profiles of e2e tests: a profile named `<prefix><owner pid>-...` under the temp folder, the Chromium-family processes naming it, and the sweep that ends and removes the profiles of dead owners (a killed run). Exports profilePids, killByProfile, endTrackedBrowser, removeProfile, sweepStaleProfiles.
import { readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadScaledMs } from './calibration.ts';
import { endTracked, spawnTracked } from './children.ts';
import { pidAlive } from './pid-alive.ts';

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

// Runs one Windows PowerShell command windowless and answers its standard output.
const powershell = async (script: string): Promise<string> => {
  const child = spawnTracked(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
    // Tests run side by side: the child check after one of them would end the queries of the others.
    life: 'driver',
  });
  const out: string[] = [];
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk.toString('utf8')));
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', () => {
      resolve();
    });
  });
  return out.join('');
};

// Chrome, Chromium and Edge processes whose command line names the profile folder's leaf (Edge relaunches under another pid).
const byProfile = (leaf: string): string =>
  `Get-CimInstance Win32_Process -Filter "Name='chrome.exe' or Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${leaf}*' }`;

/** The pids of every browser process whose command line names the profile folder `leaf`. */
export const profilePids = async (leaf: string): Promise<readonly number[]> =>
  (await powershell(`${byProfile(leaf)} | ForEach-Object { $_.ProcessId }`))
    .split(/\r?\n/u)
    .filter((line) => /^\d+$/u.test(line.trim()))
    .map(Number);

// How long the passes go on for a process no kill ends.
const REFUSED_SECONDS = 40;

/**
 * Ends every browser process whose command line names the profile folder `leaf`: passes until one lists none that is not killed yet, as
 * the first misses a child the browser was starting. A killed one may stay listed for seconds (13.12.2026: 24 of 24 profiles) or longer
 * than any test (end-process.ts): it is waited for shortly and not killed again.
 */
export const killByProfile = async (leaf: string): Promise<void> => {
  await powershell(
    [
      `$end = (Get-Date).AddSeconds(${String(REFUSED_SECONDS)}); $killed = @()`,
      `do { $ids = @(${byProfile(leaf)} | ForEach-Object { $_.ProcessId } | Where-Object { $killed -notcontains $_ })`,
      'foreach ($id in $ids) { try { Stop-Process -Id $id -Force -ErrorAction Stop; $killed += $id } catch { Start-Sleep -Milliseconds 50 } }',
      '} while ($ids.Count -gt 0 -and (Get-Date) -lt $end)',
      'if ($killed.Count -gt 0) { Wait-Process -Id $killed -Timeout 2 -ErrorAction SilentlyContinue }',
    ].join('; '),
  );
};

/**
 * Ends the browser `child` with all it started, then what else runs on the profile `leaf`: Edge starts itself anew under another pid. The
 * child first: once killed by its profile it is a process taskkill refuses.
 */
export const endTrackedBrowser = async (
  child: ReturnType<typeof spawnTracked>,
  leaf: string,
): Promise<void> => {
  await endTracked(child);
  await killByProfile(leaf);
};

/**
 * Removes a profile folder, retrying while the browser still holds its files, each wait longer than the last. One still held after that
 * is said and stays for the sweep of a later run: it is nothing the test is about.
 */
export const removeProfile = async (dir: string): Promise<void> => {
  try {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: loadScaledMs(200) });
  } catch (error) {
    process.stderr.write(`e2e: the profile ${dir} stays for the next sweep: ${String(error)}\n`);
  }
};

/** Ends the browser of, and removes, every temp profile `<prefix><pid>-...` whose owner pid is gone. */
export const sweepStaleProfiles = async (prefix: string): Promise<void> => {
  const root = tmpdir();
  const owned = new RegExp(`^${prefix}(\\d+)-`, 'u');
  for (const name of await readdir(root)) {
    const owner = owned.exec(name)?.[1];
    if (owner !== undefined && !pidAlive(Number(owner))) {
      await killByProfile(name);
      await removeProfile(join(root, name));
    }
  }
};
