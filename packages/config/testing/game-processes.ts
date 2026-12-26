// The game probe (S7 R16, R18): the one tasklist read, the game images in it, and the refusal line the budget guard prints, for the budget tests and the gate's budget leg alike.
const GAME_IMAGE = /^PathOfExile/iu;
const FIRST_CSV_FIELD = /^"([^"]+)"/u;

/** The windowless listing both callers run: an absolute path, so PATH cannot pick another tasklist. */
export const TASKLIST = 'C:\\Windows\\System32\\tasklist.exe';
export const TASKLIST_ARGS: readonly string[] = Object.freeze(['/fo', 'csv', '/nh']);

/** What a runner hands back from one tasklist run: a spawn error or a timeout in `error`. */
export type Listing = {
  readonly code: number | null;
  readonly error: string | undefined;
  readonly stdout: string;
};

/** Running game images, or why the probe failed. A failed probe is never "no game". */
export type GameProbe =
  | { readonly ok: true; readonly names: readonly string[] }
  | { readonly ok: false; readonly why: string };

/** Every image name in the listing. None = not a tasklist CSV (a failed probe). */
export const tasklistImages = (tasklistCsv: string): readonly string[] =>
  tasklistCsv
    .split(/\r?\n/u)
    .map((line) => FIRST_CSV_FIELD.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);

/** The PathOfExile* image names, matched on the image name only. */
export const gameProcesses = (tasklistCsv: string): readonly string[] =>
  tasklistImages(tasklistCsv).filter((name) => GAME_IMAGE.test(name));

/**
 * Runs tasklist through the caller's runner (the gate's leg runner, a test's tracked spawn). A failed run
 * and a listing with no process at all are failed probes (decision 28.11.2026: the budget guard reads an
 * empty listing as the gate does, never as a closed game).
 */
export const probeGame = async (
  runner: (cmd: string, args: readonly string[]) => Promise<Listing>,
): Promise<GameProbe> => {
  const listing = await runner(TASKLIST, TASKLIST_ARGS);
  if (listing.error !== undefined || listing.code !== 0) {
    return { ok: false, why: listing.error ?? `tasklist exited ${String(listing.code)}` };
  }
  if (tasklistImages(listing.stdout).length === 0) {
    return { ok: false, why: 'tasklist listed no process' };
  }
  return { ok: true, names: gameProcesses(listing.stdout) };
};

/** The reason a budget is not measured, "game running: <images>". */
export const gameRunningNote = (names: readonly string[]): string =>
  `game running: ${names.join(', ')}`;

/** The line that opens the guard's refusal: the gate reads only lines that start with it. */
const REFUSAL_MARKER = '[ew-budget-refused] ';

/** The one line the budget guard prints when it skips a test because the game runs. */
export const refuseWhileGameRuns = (names: readonly string[]): string =>
  `${REFUSAL_MARKER}budget not measured: ${gameRunningNote(names)}`;

/** The game images named on refusal lines (a line that starts with the marker), each once. */
export const refusedGames = (output: string): readonly string[] => {
  const prefix = refuseWhileGameRuns([]);
  const names = output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(prefix) && l.length > prefix.length)
    .flatMap((l) => l.slice(prefix.length).split(', '));
  return [...new Set(names)];
};
