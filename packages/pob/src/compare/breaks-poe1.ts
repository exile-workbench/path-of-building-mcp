// What counts as broken in PoE1, as data (S41 R14). The shape and the rows both games share stand in breaks-poe2.ts.
import { ailment, SHARED_WARNINGS, sharedImmunities } from './breaks-poe2.ts';
import type { BreakTable, WarningRule } from './breaks-poe2.ts';

/** `vendor/pob1/src/Modules/Build.lua:2514-2546`, `vendor/pob1/src/Modules/BuildDisplayStats.lua:140`. */
const WARNINGS_POE1 = [
  {
    pattern: /^You do not meet the Omniscience requirement of (.+)$/,
    source: 'You do not meet the Omniscience requirement of ',
    meaning: 'requirement',
    what: 'not enough Omniscience for',
    ends: 'Omni',
    need: 'ReqOmni',
  },
  {
    pattern: /^You have too many gems in your (.+) slot$/,
    source: 'You have too many gems in your ',
    meaning: 'limit',
    what: 'more gems than sockets in',
  },
  {
    pattern: /^You have more than one Aspect skill active$/,
    source: 'You have more than one Aspect skill active',
    meaning: 'limit',
    what: 'more than one Aspect skill on',
  },
  {
    pattern: /^You may have too much cast speed or too little cooldown reduction/,
    source: 'You may have too much cast speed or too little cooldown reduction',
    meaning: 'limit',
    what: "more cast speed than the cooldown of Vixen's Entrapment can follow",
  },
  {
    pattern: /^Vixen's calculation mode for Doom Blast is selected/,
    source: "Vixen's calculation mode for Doom Blast is selected",
    meaning: 'requirement',
    what: "no Vixen's Entrapment, which the chosen mode of Doom Blast counts on",
  },
  {
    // The anoint that went is named as what the old item carried.
    pattern: /^You have eligible items missing an anoint: /,
    source: 'You have eligible items missing an anoint: ',
    meaning: 'said elsewhere',
    what: '',
  },
] as const satisfies readonly WarningRule[];

export const poe1Breaks = (): BreakTable => ({
  warnings: [...SHARED_WARNINGS, ...WARNINGS_POE1],
  unreserved: [
    { output: 'LifeUnreserved', label: 'Unreserved life', least: 1 },
    { output: 'ManaUnreserved', label: 'Unreserved mana', least: 0 },
  ],
  resistances: ['Fire', 'Cold', 'Lightning', 'Chaos'],
  // Scorch, brittle and sap are of this game alone (`vendor/pob1/src/Modules/Data.lua:420`).
  immunities: [
    ...sharedImmunities(),
    ailment('Scorch', 'scorch'),
    ailment('Brittle', 'brittle'),
    ailment('Sap', 'sap'),
  ],
});
