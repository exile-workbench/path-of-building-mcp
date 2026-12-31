// The command `try`: one list of changes on a held build, measured and told whole. No build is made of it.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import { ChangesSchema } from '../changes/change.ts';
import type { AskedChange } from '../changes/change.ts';
import { rowLines } from '../compare/row-text.ts';
import { guideLines } from '../measure/guide.ts';
import { stateLines, statesStandOn, worstState } from '../measure/in-states.ts';
import { columnText } from '../measure/order.ts';
import type { MeasuredList } from '../measure/measure.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import { alsoInArgument, statesIn } from './also-in.ts';
import { planAndOptions } from './ask-engine.ts';
import { itemIdsOf, resolveCandidates } from './candidates.ts';
import { candidateName } from './change-words.ts';
import { buildIdArgument, command } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { fileNoteRows, readHeld } from './held-build.ts';
import type { FileNote } from '../builds/build.ts';
import { answerOnBasis, guideItemRows, rowRefusal, skipGuideArgument } from './measured-answer.ts';

type Asked = {
  readonly id: string;
  readonly changes: readonly AskedChange[];
  readonly states: readonly (readonly AskedChange[])[];
  readonly skip: string | undefined;
};

type Done = {
  readonly id: string;
  readonly file: FileNote;
  readonly basis: Basis;
  readonly row: MeasuredRow;
  readonly guide: readonly Row[];
  /** What the answer says before anything else. */
  readonly first: readonly string[];
  readonly recordNotes: readonly string[];
  readonly states: MeasuredList['states'];
  /** The items of the changes, by the id a later call takes. */
  readonly items: readonly { readonly slot: string; readonly id: string }[];
};

const tryOnce = async (
  { id, changes, states, skip }: Asked,
  call: Call,
): Promise<Result<Done, Refusal>> => {
  const read = await readHeld(id, call);
  if (!read.ok) {
    return read;
  }
  const { build, measured, file } = read.value;
  const guided = await planAndOptions(build, { changes, skip }, call);
  if (!guided.ok) {
    return guided;
  }
  const { plan, options } = guided.value;
  const named = { name: candidateName({ changes }, measured.facts), changes };
  const candidates = await resolveCandidates(read.value, [named], call);
  if (!candidates.ok) {
    return candidates;
  }
  const alsoIn = await statesIn(read.value, states, call);
  if (!alsoIn.ok) {
    return alsoIn;
  }
  const done = await call.measure({
    ...{ build, options, candidates: candidates.value, alsoIn: alsoIn.value },
    ...{ guide: plan.candidates, signal: call.signal },
  });
  if (!done.ok) {
    return done;
  }
  // A caller that went is no row of its own answer.
  call.signal.throwIfAborted();
  const { base, rows, guide, recordNotes, states: measuredIn } = done.value;
  const [row] = rows;
  if (row === undefined) {
    throw new Error('a try gave no row');
  }
  if (row.reason !== null) {
    return { ok: false, error: rowRefusal(row) };
  }
  return {
    ok: true,
    value: {
      ...{ id: build.id, file, row, guide, recordNotes, states: measuredIn },
      basis: basisOf(build, base.facts, call.versions[build.game]),
      first: guideLines(plan, guide),
      items: row.changes.flatMap((change) =>
        change.kind === 'item' ? [{ slot: change.slot, id: call.items.idOf(change.text) }] : [],
      ),
    },
  };
};

/** What the change is worth to the build as it is given. */
const givenText = (row: MeasuredRow): string => {
  const breaks = row.losses.filter((loss) => loss.breaks);
  const numbers = row.columns.map(columnText).join('; ');
  if (breaks.length > 0) {
    const what = breaks.map((loss) => loss.what).join('; ');
    return `This change BREAKS the build: ${what}. The numbers below do not make up for that. ${numbers}`;
  }
  if (row.status === 'not-modelled') {
    return `What this change is worth is not known: Path of Building counts a part of it for nothing. Without that part: ${numbers}`;
  }
  if (row.zero !== null) {
    return `This change moves nothing at all: ${row.zero.text}`;
  }
  return `This change breaks nothing that Path of Building checks. ${numbers}`;
};

/** The first line: what the change is worth, before anything of how it was measured. A state that breaks more stands before all. */
const verdictText = (row: MeasuredRow): string => {
  const worst = worstState(row);
  return worst === null
    ? givenText(row)
    : `In the state "${worst.state}" this change BREAKS what it leaves whole as the build is given: ${worst.what}. As the build is given: ${givenText(row)}`;
};

const GUIDE_TITLE = "The guide's own item in that slot, for comparison:";

const itemRows = (items: Done['items']): readonly string[] =>
  items.map(
    ({ slot, id }) =>
      `The item for ${slot} is held as ${id}: a later call takes that as \`id\` in place of its text`,
  );

const tried = (done: Done): { readonly ok: true; readonly value: Answered } => {
  const { id, file, basis, row, guide, first, recordNotes, items, states } = done;
  return answerOnBasis(
    [
      ...first,
      verdictText(row),
      ...stateLines(row, 'all'),
      ...statesStandOn(states),
      ...recordNotes,
      ...fileNoteRows(file),
      '',
      ...guideItemRows(GUIDE_TITLE, guide),
      ...rowLines(row),
      '',
      `Nothing was changed: build ${id} is as it was. \`change\` with the same \`changes\` makes a new build of it`,
      ...itemRows(items),
    ],
    {
      basis,
      more: '`try` with fewer changes at once',
      data: {
        ...{ build_id: id, row, guide, file, basis, items },
        notes: [...first, ...recordNotes],
      },
    },
  );
};

export const tryCommand: Command = command({
  name: 'try',
  purpose:
    'Measures what one change, or several made together, would do to a held build, and changes nothing: use it before an item is bought, a passive taken or a gem swapped. It returns what breaks, what is lost, what is gained, each with both ends, and why when nothing moves. It takes one list of changes a call, and with `also_in` measures it in other states of the build too: `rank` compares many, `change` keeps the result. A condition of play, as how often a buff is up, it cannot judge.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    changes: ChangesSchema.describe(
      'The changes of one state, made in their order, all or none. For example [{"kind": "passive", "add": "Heavy Buffer"}] or [{"kind": "item", "slot": "Ring 1", "text": "Rarity: RARE ..."}]',
    ),
    also_in: alsoInArgument(
      'The change is measured in each of them too, against the build in that state, and the answer says what breaks there.',
    ),
    skip_guide: skipGuideArgument(),
  }),
  run: async ({ build_id: id, changes, also_in: states = [], skip_guide: skip }, call) => {
    const release = call.items.pin(itemIdsOf([changes, ...states].flat(), call.items));
    try {
      const done = await tryOnce({ id, changes, states, skip }, call);
      return done.ok ? tried(done.value) : done;
    } finally {
      release();
    }
  },
});
