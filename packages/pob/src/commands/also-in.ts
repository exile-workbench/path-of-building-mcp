// The argument `also_in` of `try`, `rank`, `outfit`, `search` and `upgrades`: other states of the build a change, a set or a found listing has to hold in, and how they are made whole.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import { ChangesSchema } from '../changes/change.ts';
import type { AskedChange } from '../changes/change.ts';
import { stateRefusal } from '../measure/no-numbers.ts';
import type { AskedState } from '../measure/place.ts';
import { resolveCandidates } from './candidates.ts';
import { candidateName } from './change-words.ts';
import type { Call } from './command.ts';
import { readNow } from './held-build.ts';
import type { Read } from './held-build.ts';

const MAX_STATES = 4;

/** `use` says what the command does in the states. */
export const alsoInArgument = (
  use: string,
): z.ZodOptional<z.ZodType<readonly (readonly AskedChange[])[]>> =>
  z
    .array(ChangesSchema)
    .max(MAX_STATES)
    .optional()
    .describe(
      `Other states of the build, each a list of any changes \`change\` takes. ${use} For example [[{"kind":"skill-choices","skill":"War Banner","on":false}],[{"kind":"weapon-sets","skill":"all","sets":[1]}]]: a banner planted by hand is down, and weapon set 1 is in hand`,
    );

/** The asked states as the engine takes them. One it cannot take refuses the call: nothing would be proven in it. */
export const statesIn = async (
  read: Pick<Read, 'build' | 'measured'>,
  asked: readonly (readonly AskedChange[])[],
  call: Call,
): Promise<Result<readonly AskedState[], Refusal>> => {
  if (asked.length === 0) {
    return { ok: true, value: [] };
  }
  const named = asked.map((changes) => ({
    name: candidateName({ changes }, read.measured.facts),
    changes,
  }));
  const candidates = await resolveCandidates(read, named, call);
  if (!candidates.ok) {
    return candidates;
  }
  const states: AskedState[] = [];
  for (const candidate of candidates.value) {
    if ('refused' in candidate) {
      const { message, names = [] } = candidate.refused;
      const refusal = stateRefusal(candidate.name, message);
      return {
        ok: false,
        error: { ...refusal, ...(names.length === 0 ? {} : { hint: names.join(', ') }) },
      };
    }
    states.push(candidate);
  }
  return { ok: true, value: states };
};

/** The same for a command whose own run reads the build. */
export const statesOfBuild = async (
  build: PobBuild,
  asked: readonly (readonly AskedChange[])[],
  call: Call,
): Promise<Result<readonly AskedState[], Refusal>> => {
  if (asked.length === 0) {
    return { ok: true, value: [] };
  }
  const read = await readNow(build, call);
  return read.ok ? statesIn(read.value, asked, call) : read;
};
