// The command `carry` (S43 R12, R13): a held build with the config, main skill, weapon sets, flasks and skill choices of an earlier one, as a new build beside both.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { CARRY_PARTS, type CarryPartName } from '../lines/carry.ts';
import {
  bothHeadlines,
  carryData,
  type CarryDeps,
  type MakeChange,
  carryOver,
  carryRows,
  type EarlierBuild,
  earlierText,
} from '../lines/proposal.ts';
import { makeChange } from './change.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { readHeld, stored, type Read } from './held-build.ts';

type CarryArgs = {
  readonly id: string;
  readonly from: string | undefined;
  readonly parts: readonly CarryPartName[] | undefined;
};

const NAME_ONE =
  'name the build to take the state from as `from_build_id`: `builds` lists the held ones';

const namedBuild = async (
  id: string,
  { build: now }: Read,
  call: Call,
): Promise<Result<EarlierBuild, Refusal>> => {
  const read = await readHeld(id, call);
  if (!read.ok) {
    return read;
  }
  const { build } = read.value;
  return build.game === now.game
    ? {
        ok: true,
        value: { id: build.id, label: build.label, xml: build.xml, atMs: build.loadedAtMs },
      }
    : refuse(
        'bad-arguments',
        `Build ${now.id} is of ${now.game} and ${build.id} of ${build.game}: no state goes from one game to the other. Nothing was carried.`,
      );
};

const earlierInLine = async (
  { build: { id } }: Read,
  { lines }: CarryDeps,
): Promise<Result<EarlierBuild, Refusal>> => {
  const found = await stored(async () => {
    const line = await lines.lineOf(id);
    return line === null ? ({ kind: 'none' } as const) : lines.earlier(line);
  });
  if (!found.ok) {
    return found;
  }
  const earlier = found.value;
  switch (earlier.kind) {
    case 'held':
      return earlier.value.id === id
        ? refuse(
            'bad-arguments',
            `Build ${id} is itself the earlier state of its line, nothing was carried.`,
            NAME_ONE,
          )
        : { ok: true, value: earlier.value };
    case 'none':
      return refuse(
        'bad-arguments',
        `The line of build ${id} has no earlier state: no file, change or carry joined it. Nothing was carried.`,
        NAME_ONE,
      );
    case 'broken':
    case 'unreadable':
      return refuse(
        'file-unreadable',
        `The earlier state of build ${id} is not known, the file ${earlier.file} of its line gives none: ${earlier.reason}. Nothing was carried.`,
        NAME_ONE,
      );
  }
};

/** `make` is how `change` makes a build. */
export const carryHeld = async (
  { id, from, parts }: CarryArgs,
  make: MakeChange,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const deps: CarryDeps = { lines: call.lines, make, nowMs: call.clock.nowMs };
  if (from === id) {
    return refuse(
      'bad-arguments',
      '`from_build_id` names the same build as `build_id`, nothing was carried.',
      NAME_ONE,
    );
  }
  const now = await readHeld(id, call);
  if (!now.ok) {
    return now;
  }
  const earlier =
    from === undefined
      ? await earlierInLine(now.value, deps)
      : await namedBuild(from, now.value, call);
  if (!earlier.ok) {
    return earlier;
  }
  const done = await carryOver({ earlier: earlier.value, now: now.value, parts }, deps.make, call);
  if (!done.ok) {
    return done;
  }
  const { value } = done;
  const source = earlierText(value.earlier, deps.nowMs());
  const data = { parent_id: id, ...carryData(value) };
  if (value.build === null) {
    const first = `Nothing went over to ${id}, no new build was made. The state was that of ${source}`;
    return answer([first, ...carryRows(value)], '`parts`', data);
  }
  const { build, basis, headline } = value.build;
  const joined = await stored(async () => deps.lines.join({ ...build, file: null }, 'carry', id));
  if (!joined.ok) {
    return joined;
  }
  if (!joined.value.ok) {
    return joined.value;
  }
  const first = `New build ${build.id} "${build.label}": ${id} with the state of ${source}. ${id} stays as it was`;
  return answer(
    [first, ...carryRows(value), ...bothHeadlines(now.value, value.build)],
    '`parts` with fewer parts',
    { ...data, basis, ...headline, before: { basis: now.value.basis, ...now.value.headline } },
  );
};

export const carryCommand: Command = command({
  name: 'carry',
  purpose:
    'Makes a new build of a held one with the state of an earlier build: config, main skill, weapon sets, flasks and what is chosen for each skill. Use it after an import, which brings none of these. It names each thing that went over with the build it comes from, and what found no place. Items, gems and passives stay those of `build_id`.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    from_build_id: buildIdArgument()
      .optional()
      .describe(
        'The held build the state comes from. Without it: the build of the same character that was loaded from a file, changed or carried last',
      ),
    parts: z
      .array(z.enum(CARRY_PARTS))
      .min(1)
      .max(CARRY_PARTS.length)
      .optional()
      .describe('What goes over. Without it: all of it'),
  }),
  run: async ({ build_id: id, from_build_id: from, parts }, call) =>
    carryHeld({ id, from, parts }, makeChange, call),
});
