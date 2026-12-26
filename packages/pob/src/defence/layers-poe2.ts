// What the defence report of a PoE2 build shows beside the parts both games have: deflection, spirit, the stun threshold (S43 R45, R46).
import { poe2Headline } from '../answers/headline-poe2.ts';
import { numberOf, numberText } from '../answers/value.ts';
import type { Outputs } from '../engine/protocol.ts';
import { AILMENTS, NOT_IN_MAX_HIT, evasionOf } from './layers-poe1.ts';
import type { DefenceTable } from './layers-poe1.ts';

// `vendor/pob2/src/Modules/CalcDefence.lua:2619-2622`.
const deflectNotes = (outputs: Outputs): readonly string[] => [
  `takes ${numberText(numberOf(outputs, 'DeflectEffect') ?? 0)}% off a deflected hit`,
  numberOf(outputs, 'DeflectChance') === 100
    ? 'in the max hits'
    : `${NOT_IN_MAX_HIT}, PoB counts it there only at 100%`,
];

export const poe2Defence = (): DefenceTable => ({
  layers: [
    evasionOf(poe2Headline().evaded, []),
    {
      name: 'deflection',
      cells: [
        { name: 'DeflectionRating', label: 'Deflection rating', unit: '' },
        { name: 'DeflectChance', label: 'Chance to deflect', unit: '%', notes: deflectNotes },
      ],
    },
  ],
  ailments: AILMENTS,
  also: [
    { name: 'Spirit', label: 'Spirit', unit: '' },
    { name: 'SpiritUnreserved', label: 'Spirit left unreserved', unit: '' },
    { name: 'StunThreshold', label: 'Stun threshold', unit: '' },
  ],
  notInMaxHit: 'evasion, block, a deflect chance below 100%, a second hit, damage over time',
});
