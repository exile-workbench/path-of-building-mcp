// The one line a held run leaves in the daemon's log (S41 R29): what it cost, and how many of its rows a cache of results would have had. It names no build, no change and no argument.
import { createHash } from 'node:crypto';
import type { PobDeps } from './command.ts';
import type { EndedRun } from './ended-run.ts';

const DAY_MS = 86_400_000;
/** One key is some hundred bytes, so this is a few MB at most. The oldest go first. */
const KEYS_KEPT = 20_000;

export const createRunLog = ({
  clock,
  engines,
  log,
}: Pick<PobDeps, 'clock' | 'engines' | 'log'>): ((run: EndedRun) => void) => {
  /** When each row was measured last, the oldest first. */
  const seen = new Map<string, number>();
  const isRepeated = (key: string, now: number): boolean => {
    const last = seen.get(key);
    seen.delete(key);
    seen.set(key, now);
    return last !== undefined && now - last < DAY_MS;
  };
  return ({ command, game, pin, buildId, tookMs, measured }) => {
    const now = clock.monoMs();
    const repeated = measured.filter((changes) => {
      const whole = JSON.stringify([pin, buildId, changes]);
      return isRepeated(createHash('sha256').update(whole).digest('base64'), now);
    }).length;
    for (const key of [...seen.keys()].slice(0, Math.max(0, seen.size - KEYS_KEPT))) {
      seen.delete(key);
    }
    log.info({
      msg: 'pob.held-run',
      ...{ command, game, rows: measured.length, repeated24h: repeated },
      ...{ engines: engines.state().alive[game], tookMs: Math.round(tookMs) },
    });
  };
};
