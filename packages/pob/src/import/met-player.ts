// A ladder player out of the store of met players: his build, or what the store says where it has none.
import type { MetPlayer } from '@exile-workbench/contracts/pob';
import type { BuildSource } from '../builds/build.ts';
import type { BuildText } from '../builds/read-build.ts';
import { closest } from '../config/closest.ts';
import type { DoorRefusal } from '../doors/port.ts';
import { refuse } from '../commands/command.ts';
import { type Refused, timeText } from './door-words.ts';

export type Met = { readonly ok: true; readonly player: MetPlayer | null } | DoorRefusal;
export type HeldPlayer = Extract<MetPlayer, { readonly state: 'held' }>;

const NAMES_SHOWN = 5;

const at = (ms: number): string => new Date(ms).toISOString();

export const heldIn = (met: Met): HeldPlayer | null =>
  met.ok && met.player?.state === 'held' ? met.player : null;

type HeldBuild = {
  readonly text: BuildText;
  readonly source: Extract<BuildSource, { readonly kind: 'ladder' }>;
  readonly asOf: string;
  readonly notes: readonly string[];
};

export const heldBuild = ({ league, code, takenAtMs, changedAtMs }: HeldPlayer): HeldBuild => {
  const asOf = at(takenAtMs);
  return {
    text: { kind: 'code', text: code },
    source: { kind: 'ladder', asOf },
    asOf,
    notes: [
      `A ladder build of the league ${league} as of ${timeText(asOf)}, out of the store of met players: the player can wear other things now`,
      ...(changedAtMs === null
        ? []
        : [
            `WARNING: the store met this player in a later state too, at ${timeText(at(changedAtMs))}, and has no code of it: this build is the older one`,
          ]),
    ],
  };
};

/** What a store that gave no build says of the player. */
export type Unmet = { readonly said: string; readonly hint?: string };

/** Null = there is no such store, and nothing to say of it. */
export const unmetOf = (met: Met, name: string): Unmet | null => {
  if (!met.ok) {
    // `off` = this host has no doors at all, which the ladder's own refusal says.
    return met.code === 'off'
      ? null
      : { said: `The store of met players was not read: ${met.message}.` };
  }
  const { player } = met;
  switch (player?.state) {
    case undefined:
    case 'held':
      return null;
    case 'no-code':
      return {
        said: `The store of met players has met this one, last at ${timeText(at(player.metAtMs))}, and holds no export code. ${player.reason}`,
        ...(player.isAsked ? { hint: 'give the same call again in a minute or two' } : {}),
      };
    case 'unknown': {
      const names = closest(name, player.names, NAMES_SHOWN);
      return {
        said: 'The store of met players holds nobody of that account and name.',
        ...(names.length === 0
          ? {}
          : { hint: `the closest characters of that account in the store: ${names.join(', ')}` }),
      };
    }
  }
};

/** What the ladder archive refuses, behind what the store said. */
export const withUnmet = (unmet: Unmet | null, { error }: Refused): Refused =>
  unmet === null
    ? { ok: false, error }
    : refuse(error.code, `${unmet.said} ${error.message}`, unmet.hint ?? error.hint);
