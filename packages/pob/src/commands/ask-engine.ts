// What a command asks an engine about one build, and an engine's failure in words that name the build (S40 R4, R6, R22).
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { AskedChange } from '../changes/change.ts';
import type { EngineReply } from '../engine/ask.ts';
import type { Explained, ExplainRequest } from '../engine/explain-request.ts';
import type {
  Change,
  ConfigOption,
  EngineRequest,
  EngineValues,
  Imported,
  Listed,
  Measured,
  Measurement,
  Names,
  Probed,
  ReadListing,
} from '../engine/protocol.ts';
import type { Prepared } from '../import/prepare.ts';
import type { Weighed, WeightsRequest } from '../engine/weights-request.ts';
import { slotsToBuy } from '../measure/guide.ts';
import type { GuidePlan } from '../measure/guide.ts';
import { refuse } from './command.ts';
import type { Call } from './command.ts';

const PRINTED_SHOWN = 10;
const PRINTED_WIDTH = 200;

export type AskedBuild = Pick<PobBuild, 'id' | 'game' | 'xml'>;

const lastLines = (printed: readonly string[]): string => {
  const shown = printed.slice(-PRINTED_SHOWN).map((line) => line.slice(0, PRINTED_WIDTH));
  return shown.length === 0
    ? 'PoB printed nothing before that'
    : `the last lines PoB printed: ${shown.join(' | ')}`;
};

const firstLine = (text: string): string => text.split('\n', 1)[0] ?? '';

type Failed = Extract<EngineReply, { readonly ok: false }>;

// The engine itself knows no id (R4).
const engineRefusal = (
  id: string,
  request: EngineRequest,
  { code, message, printed }: Failed,
): { readonly ok: false; readonly error: Refusal } => {
  switch (code) {
    case 'off':
      return refuse('off', `Path of Building does not answer: ${message}. Nothing was measured.`);
    case 'busy':
      return refuse(
        'busy',
        `Build ${id} was not measured: ${message}.`,
        'try once more when a running command has answered',
      );
    case 'engine-timeout':
      return refuse(
        'engine-timeout',
        `Build ${id} was not measured: ${message}.`,
        'try once more, the next call gets a new engine',
      );
    case 'engine-died':
      return refuse('engine-died', `Build ${id} was not measured. ${message}.`, lastLines(printed));
    case 'bug':
      return refuse(
        'engine-died',
        `Build ${id} was not measured: this module failed on it, which says nothing about the build. ${firstLine(message)}`,
        lastLines(printed),
      );
    case 'refused-by-pob':
      return 'changes' in request && request.changes.length > 0
        ? refuse(
            'bad-arguments',
            `Path of Building did not take the changes on build ${id}: ${message}. Nothing was changed.`,
          )
        : refuse(
            'bad-build',
            `Path of Building does not take build ${id}: ${message}. Nothing was measured.`,
          );
  }
};

/** What a question to an engine takes of a call. */
export type EngineCall = Pick<Call, 'engines' | 'signal' | 'runId'>;

const ask = async (
  { id, game }: AskedBuild,
  request: EngineRequest,
  { engines, signal, runId }: EngineCall,
): Promise<Result<EngineValues[EngineRequest['op']], Refusal>> => {
  const reply = await engines.ask(game, request, {
    signal,
    ...(runId === undefined ? {} : { runId }),
  });
  return reply.ok ? reply : engineRefusal(id, request, reply);
};

const otherAnswer = (op: string): Error =>
  new Error(`the engine answered "${op}" with another shape`);

const measuredBy = async (
  request: Extract<EngineRequest, { readonly op: 'measure' }>,
  build: AskedBuild,
  call: Call,
): Promise<Result<Measured, Refusal>> => {
  const reply = await ask(build, request, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('facts' in reply.value)) {
    throw otherAnswer('measure');
  }
  return { ok: true, value: reply.value };
};

/** The build after `changes`, all its numbers and facts. No change = the build as it is. */
export const measure = async (
  build: AskedBuild,
  changes: readonly Change[],
  call: Call,
): Promise<Result<Measured, Refusal>> =>
  measuredBy({ op: 'measure', xml: build.xml, changes }, build, call);

/** A build as somebody's file has it: one of an older PoB 2 comes with the quest rewards that one counted. */
export const measureFile = async (
  build: AskedBuild,
  call: Call,
): Promise<Result<Measured, Refusal>> =>
  measuredBy({ op: 'measure', xml: build.xml, changes: [], isFile: true }, build, call);

const isExplained = (value: EngineValues[EngineRequest['op']]): value is Explained<Measurement> =>
  'refused' in value || ('base' in value && typeof value.base === 'object' && 'read' in value.base);

/** A new build of a character, by PoB's own import. */
export const importCharacter = async (
  { game, character, nameHash }: Prepared,
  call: Call,
): Promise<Result<Imported, Refusal>> => {
  const request = { op: 'import', character: JSON.stringify(character), nameHash } as const;
  const reply = await ask({ id: 'of this character', game, xml: '' }, request, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('placed' in reply.value)) {
    throw otherAnswer('import');
  }
  return { ok: true, value: reply.value };
};

type Probe = {
  readonly probes: readonly (readonly Change[])[];
  /** The outputs to read. */
  readonly names: readonly string[];
};

/** The build after each list of changes alone. */
export const probe = async (
  build: AskedBuild,
  { probes, names }: Probe,
  call: Call,
): Promise<Result<Probed, Refusal>> => {
  const reply = await ask(build, { op: 'probe', xml: build.xml, probes, names }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('rows' in reply.value && 'base' in reply.value)) {
    throw otherAnswer('probe');
  }
  return { ok: true, value: reply.value };
};

/** The build and what makes its numbers, with `changes` a second time after them. Nothing is saved (S44 R1). */
export const explain = async (
  build: AskedBuild,
  asked: Pick<ExplainRequest<Change>, 'changes' | 'read'>,
  call: EngineCall,
): Promise<Result<Explained<Measurement>, Refusal>> => {
  const reply = await ask(build, { op: 'explain', xml: build.xml, ...asked }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!isExplained(reply.value)) {
    throw otherAnswer('explain');
  }
  return { ok: true, value: reply.value };
};

/** The candidates of a list by name, or the caller's own, made whole on the build. */
export const list = async (
  build: AskedBuild,
  asked: Extract<EngineRequest, { readonly op: 'list' }>['ask'],
  call: Call,
): Promise<Result<Listed, Refusal>> => {
  const reply = await ask(build, { op: 'list', xml: build.xml, ask: asked }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('note' in reply.value || 'refused' in reply.value)) {
    throw otherAnswer('list');
  }
  return { ok: true, value: reply.value };
};

/** The worth of the next lines of a category on a blank item (S42 R6). */
export const weigh = async (
  build: AskedBuild,
  page: Omit<WeightsRequest, 'op' | 'xml'>,
  call: EngineCall,
): Promise<Result<Weighed, Refusal>> => {
  const reply = await ask(build, { op: 'weights', xml: build.xml, ...page }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('last' in reply.value || 'refused' in reply.value)) {
    throw otherAnswer('weights');
  }
  return { ok: true, value: reply.value };
};

type Found = Pick<Extract<EngineRequest, { readonly op: 'read-listing' }>, 'slot' | 'from'>;

/** One item as PoB reads it. Nothing of the build changes. */
export const readListing = async (
  build: AskedBuild,
  { slot, from }: Found,
  call: EngineCall,
): Promise<Result<ReadListing, Refusal>> => {
  const reply = await ask(build, { op: 'read-listing', xml: build.xml, slot, from }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('fits' in reply.value || 'refused' in reply.value)) {
    throw otherAnswer('read-listing');
  }
  return { ok: true, value: reply.value };
};

/** What a name can mean in a tree and in PoB's data. */
export const names = async (
  build: AskedBuild,
  treeVersion: string,
  call: Call,
): Promise<Result<Names, Refusal>> => {
  const reply = await ask(build, { op: 'names', treeVersion }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!('runes' in reply.value)) {
    throw otherAnswer('names');
  }
  return { ok: true, value: reply.value };
};

/** PoB's config options of the build's game. */
export const configOptions = async (
  build: AskedBuild,
  call: Call,
): Promise<Result<readonly ConfigOption[], Refusal>> => {
  const held = call.optionsHeld.get(build.game);
  if (held !== undefined) {
    return { ok: true, value: held };
  }
  const reply = await ask(build, { op: 'options' }, call);
  if (!reply.ok) {
    return reply;
  }
  if (!(reply.value instanceof Array)) {
    throw otherAnswer('options');
  }
  call.optionsHeld.set(build.game, reply.value);
  return { ok: true, value: reply.value };
};

/** What stands before a measurement of `changes`: the guide's own items for the slots they buy for, and the options of PoB. */
export const planAndOptions = async (
  build: PobBuild,
  {
    changes,
    skip,
  }: { readonly changes: readonly AskedChange[]; readonly skip: string | undefined },
  call: Call,
): Promise<
  Result<{ readonly plan: GuidePlan; readonly options: readonly ConfigOption[] }, Refusal>
> => {
  const plan = await call.guide.planOf({
    build,
    slots: slotsToBuy(changes),
    ...(skip === undefined ? {} : { skip }),
  });
  if (!plan.ok) {
    return plan;
  }
  const options = await configOptions(build, call);
  return options.ok ? { ok: true, value: { plan: plan.value, options: options.value } } : options;
};
