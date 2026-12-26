// Keeps a text answer under its size by leaving out whole rows and saying how many (S40 R17, T1.5).

/** R17: the most characters a text answer holds. */
export const TEXT_LIMIT = 12_000;

/**
 * The rows as lines, all of them when they fit in `limit`. Otherwise the first ones that fit and a last line with how
 * many are left out. `how` names the argument that shows them. A `limit` under that last line gives that line alone.
 */
export const cutRows = (rows: readonly string[], limit: number, how: string): string => {
  const whole = rows.join('\n');
  if (whole.length <= limit) {
    return whole;
  }
  const notice = (left: number): string =>
    `Cut for size, rows left out: ${String(left)} of ${String(rows.length)}. To see them: ${how}`;
  const room = limit - notice(rows.length).length;
  let size = 0;
  let kept = 0;
  for (const row of rows) {
    size += row.length + 1;
    if (size > room) {
      break;
    }
    kept += 1;
  }
  return [...rows.slice(0, kept), notice(rows.length - kept)].join('\n');
};
