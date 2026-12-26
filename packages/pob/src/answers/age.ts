// How long ago something was, in the one way every answer says it (S42 R23, R28, S43 R12): minutes under 2 hours, hours under 2 days, then days.
const MINUTE_MS = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;

const counted = (count: number, unit: string): string =>
  `${String(count)} ${unit}${count === 1 ? '' : 's'}`;

/** For example `14 minutes`, `3 hours`, `73 days`. A clock that was set back gives no age below 0. */
export const ageText = (ms: number): string => {
  const minutes = Math.max(0, Math.floor(ms / MINUTE_MS));
  if (minutes < 2 * HOUR) {
    return counted(minutes, 'minute');
  }
  return minutes < 2 * DAY
    ? counted(Math.floor(minutes / HOUR), 'hour')
    : counted(Math.floor(minutes / DAY), 'day');
};

/** The same as a time that passed. */
export const agoText = (ms: number): string => (ms < MINUTE_MS ? 'just now' : `${ageText(ms)} ago`);

/** Past a day a price can be another one by now. */
export const isOld = (ms: number): boolean => ms > DAY * MINUTE_MS;
