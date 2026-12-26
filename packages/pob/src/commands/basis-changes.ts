// What the numbers of two builds stand on and where it differs (S40 T2.1, T4): a switch of sets moves the level, the enemy and the config with it, and a loss beside them is no loss of the set.
import { basisRows } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import { ordinal } from '../builds/build-id.ts';
import { plainText, valueOf, valueText } from '../answers/value.ts';
import type { ConfigFacts, PobValue } from '../engine/protocol.ts';

export type BasisChange = {
  readonly what: string;
  readonly before: string;
  readonly after: string;
};

type Standing = { readonly basis: Basis; readonly config: ConfigFacts };

// Those rows of the basis that say what the character and its fight are. The config is compared option by option instead.
const COMPARED = [
  ...['Character', 'Tree', 'Quest rewards', 'Item set', 'Skill set', 'Config set', 'Main skill'],
  ...['Flasks and charms counted as on', 'Enemy'],
  'Modifiers typed into the config by hand, not on the character',
] as const;

const rowsOf = (basis: Basis): ReadonlyMap<string, string> =>
  new Map(
    basisRows(basis).flatMap((row) => {
      const at = row.indexOf(': ');
      return at < 0 ? [] : [[row.slice(0, at), row.slice(at + 2)] as const];
    }),
  );

const optionText = (value: PobValue | undefined): string =>
  value === undefined ? 'not set' : plainText(valueText(valueOf(value)));

/** Every difference but the config options that were `asked` for, which the answer names already. */
export const basisChanges = (
  from: Standing,
  to: Standing,
  asked: ReadonlySet<string>,
): readonly BasisChange[] => {
  const [old, now] = [rowsOf(from.basis), rowsOf(to.basis)];
  const [set, reset] = [from.config.input, to.config.input];
  const options = [...new Set([...set.keys(), ...reset.keys()])]
    .filter((option) => !asked.has(option))
    .toSorted(ordinal);
  return [
    ...COMPARED.map((what) => ({
      ...{ what, before: old.get(what) ?? 'none', after: now.get(what) ?? 'none' },
    })),
    ...options.map((option) => ({
      what: `Config option ${option}`,
      before: optionText(set.get(option)),
      after: optionText(reset.get(option)),
    })),
  ].filter(({ before, after }) => before !== after);
};
