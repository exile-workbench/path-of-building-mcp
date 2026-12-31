// What an answer about found listings says of the other states they were measured in: once for all of them, and of the one its first line names.
import { stateNotHeld, statesStandOn, worstState } from '../measure/in-states.ts';
import { breaksAlone } from '../measure/order.ts';
import type { MeasuredRow } from '../measure/row.ts';
import type { Upgrades } from './upgrade-types.ts';

type InStates = Pick<Upgrades, 'states'>;

/** Nothing when no other state was asked for. */
export const stateNotes = ({
  states,
  ended,
}: InStates & Pick<Upgrades, 'ended'>): readonly string[] => {
  const names = states.map(({ state }) => `"${state}"`).join('; ');
  return states.length === 0
    ? []
    : [
        `Each listing was measured in these states too, against the build there: ${names}. One that does not hold in all of them stands behind those that do. The score, the floors of \`hold\` and what the worn runes and anoint add are those of the build as given`,
        ...statesStandOn(states),
        ...(ended === null
          ? []
          : [
              'A listing takes one measurement more for each state, so fewer of them were measured before the end than without `also_in`',
            ]),
      ];
};

/** Behind what the slot must keep. */
export const needsNote = ({ states }: InStates): string =>
  states.length === 0 ? '' : ', in every state the most of what the worn item gives';

/** The title over the rows that gain and do not hold. */
export const notHeldTitle = ({ states }: InStates): string =>
  states.length === 0
    ? 'Better by the score, and they break something'
    : 'Better by the score, and they break something or have no numbers, as the build is given or in another state';

/** How the first line names the row that gains most: one that does not hold in a state is not the best one. */
export const leadText = (row: MeasuredRow): string =>
  stateNotHeld(row) === null
    ? 'the best measured listing is'
    : 'no measured listing that gains holds both as the build is given and in every other state asked for. The highest by the score is';

/** Whether the row holds, and where it does not. */
export const verdictText = (row: MeasuredRow): string => {
  const [broken, worst, state] = [breaksAlone(row), worstState(row), stateNotHeld(row)];
  const there =
    worst === null
      ? `it does not hold in the state "${state ?? ''}"`
      : `in the state "${worst.state}" it BREAKS ${worst.what}`;
  if (broken.length > 0) {
    const what = `but it breaks something: ${broken.map((loss) => loss.what).join('; ')}`;
    return state === null ? what : `${what}, and ${there}`;
  }
  return state === null ? 'and breaks nothing that Path of Building checks' : `but ${there}`;
};

/** Behind a row of a list that says no more of it. */
export const lossNote = (row: MeasuredRow): string => {
  if (stateNotHeld(row) !== null) {
    return `, ${verdictText(row)}`;
  }
  return breaksAlone(row).length > 0 ? ', and it breaks something' : '';
};
