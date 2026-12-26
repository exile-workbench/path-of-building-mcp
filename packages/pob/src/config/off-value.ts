// The value that turns a config option off, for the trial without it and for an assumption that lost its source (S40 R19, S41 R18).
import type { ConfigOption, PobValue } from '../engine/protocol.ts';

const NOTHING = {
  check: false,
  list: '',
  text: '',
  count: 0,
  countAllowZero: 0,
  integer: 0,
  float: 0,
} as const satisfies Readonly<Record<ConfigOption['type'], PobValue>>;

/** The way PoB's window does it: a list and a number go to their default, never away (E7). */
export const offValue = ({
  type,
  defaultValue,
  defaultPlaceholder,
  choices,
}: ConfigOption): PobValue => {
  const own = type === 'check' ? null : (defaultValue ?? defaultPlaceholder ?? choices[0]?.value);
  return own ?? NOTHING[type];
};
