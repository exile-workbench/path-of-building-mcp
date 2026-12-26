// The painted dates of every page (S14 HS10, R35; moved from the Hub's shell/time.ts 23.12.2026, S15b R27): the machine's local time by Date's local getters, DD.MM.YYYY and the 24-hour clock, never toLocale* or Intl.
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const pad = (n: number): string => String(n).padStart(2, '0');

/** HH:mm */
export const fmtClock = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** HH:mm:ss, the one formatter with seconds (the Logs screen's lines). */
export const fmtClockSec = (ms: number): string =>
  `${fmtClock(ms)}:${pad(new Date(ms).getSeconds())}`;

/** DD.MM.YYYY */
export const fmtDate = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear())}`;
};

/** DD.MM.YYYY HH:mm, no seconds. */
export const fmtDateTime = (ms: number): string => `${fmtDate(ms)} ${fmtClock(ms)}`;

// One span on R35's steps: seconds under a minute, minutes under an hour, hours under 48 h, then days.
const span = (delta: number): string => {
  if (delta < MIN) {
    return `${String(Math.floor(delta / SEC))} s`;
  }
  if (delta < HOUR) {
    return `${String(Math.floor(delta / MIN))} min`;
  }
  return delta < 2 * DAY
    ? `${String(Math.floor(delta / HOUR))} h`
    : `${String(Math.floor(delta / DAY))} d`;
};

/** A time that happened: neither null nor zero or below, which a wire sends for "never". */
export const hasTime = (ms: number | null): ms is number => ms !== null && ms > 0;

/** `never` for a zero or negative time, `just now` under 1 s or in the future, else `<n> s|min|h|d ago`. */
export const fmtAgo = (ms: number, nowMs: number): string => {
  if (!hasTime(ms)) {
    return 'never';
  }
  return nowMs - ms < SEC ? 'just now' : `${span(nowMs - ms)} ago`;
};

/** `now` at or before nowMs, else `in <n> s|min|h|d`. */
export const fmtIn = (ms: number, nowMs: number): string =>
  ms <= nowMs ? 'now' : `in ${span(ms - nowMs)}`;

/** `<n> s`, `<n> min`, `<h> h <m> min` under 48 h, `<d> d <h> h`, every number floored. */
export const fmtDuration = (ms: number): string => {
  if (ms < HOUR) {
    return span(ms);
  }
  return ms < 2 * DAY
    ? `${String(Math.floor(ms / HOUR))} h ${String(Math.floor((ms % HOUR) / MIN))} min`
    : `${String(Math.floor(ms / DAY))} d ${String(Math.floor((ms % DAY) / HOUR))} h`;
};
