// What the sources of a build say of a door of the daemon (S43 R2, D5): its refusal in its own words with the wait it named, the games by name, and a time.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal, RefusalCode } from '../answers/answer.ts';
import { refuse } from '../commands/command.ts';

export const GAME_NAMES = { poe1: 'Path of Exile 1', poe2: 'Path of Exile 2' } as const;

type DoorSays = {
  readonly code: RefusalCode;
  readonly message: string;
  readonly retryAfterS?: number;
};

type Words = {
  /** What was not read, when the door's own words do not say it. */
  readonly what?: string;
  readonly hint?: string;
};

export type Refused = Extract<Result<never, Refusal>, { readonly ok: false }>;

/** The daemon's words stand whole in the sentence, its wait stands first in the hint. */
export const doorRefusal = (
  { code, message, retryAfterS }: DoorSays,
  { what, hint }: Words = {},
): Refused => {
  const hints = [
    ...(retryAfterS === undefined
      ? []
      : [`wait ${String(retryAfterS)} s, then give the same call again`]),
    ...(hint === undefined ? [] : [hint]),
  ];
  return refuse(
    code,
    what === undefined ? message : `${what} The answer was: ${message}`,
    hints.length === 0 ? undefined : hints.join('. '),
  );
};

/** To the minute, as `builds` prints a time. */
export const timeText = (iso: string): string => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
