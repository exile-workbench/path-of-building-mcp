// One state of a build read for one number (S44 R19, R24), and what every answer of `why` about it carries.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import type { PobBuild } from '../builds/build.ts';
import { closest } from '../config/closest.ts';
import type { Measurement } from '../engine/protocol.ts';
import { DAMAGE, readAskOf } from '../why/explain.ts';
import type { Reading } from '../why/explain.ts';
import type { Explanation } from '../why/explanation.ts';
import type { FormulaTable } from '../why/table.ts';
import { explain } from './ask-engine.ts';
import { refusalOf } from './candidates.ts';
import { refuse } from './command.ts';
import type { Call } from './command.ts';
import { fileNote } from './held-build.ts';
import type { WhyHead } from './why-text.ts';

export const refusedOutput = (
  asked: string,
  { outputs }: Measurement,
): ReturnType<typeof refuse> =>
  asked === DAMAGE
    ? refuse(
        'bad-arguments',
        'There is no damage to explain: no main skill is set in this build.',
        'a change of the kind main-skill picks one. Any other output is answered without it',
      )
    : refuse(
        'bad-arguments',
        `PoB does not compute ${asked} here, so there is nothing to explain.`,
        `the closest names: ${closest(asked, [...outputs.keys()], 3).join(', ')}`,
      );

/** The build as it stands, read for the asked output. */
export const readingOf = async (
  build: PobBuild,
  { asked, table }: { readonly asked: string; readonly table: FormulaTable },
  call: Call,
): Promise<Result<Reading, Refusal>> => {
  const read = readAskOf(table, asked);
  const done = await explain(build, { changes: [], read }, call);
  if (!done.ok) {
    return done;
  }
  return 'refused' in done.value
    ? { ok: false, error: refusalOf(done.value.refused) }
    : { ok: true, value: done.value.base };
};

export const headOf = async (
  build: PobBuild,
  { answer, facts }: { readonly answer: Explanation; readonly facts: Reading['facts'] },
  call: Call,
): Promise<Result<WhyHead, Refusal>> => {
  const file = await fileNote(build, call);
  if (!file.ok) {
    return file;
  }
  const basis = basisOf(build, facts, call.versions[build.game]);
  return {
    ok: true,
    value: {
      ...{ buildId: build.id, file: file.value, notes: [] },
      answer: { basis, numbers: answer },
    },
  };
};
