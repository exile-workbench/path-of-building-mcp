// Test kit of the engine's e2e tests: an engine process, the corpus builds with their expected files, and the corpus's own comparison (the corpus spec C4).
// Test code only: nothing in the package imports it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { endTracked, spawnTracked } from '@exile-workbench/config/testing';
import { parseJson } from '@exile-workbench/contracts';
import { z } from 'zod';
import { corpusBuilds, type Case, type CorpusBuild } from '../../../tools/pob-corpus/src/builds.ts';
import { createNodeStart } from '../src/engine/node-process.ts';
import type { StartEngine } from '../src/engine/place.ts';
import type {
  BuildFacts,
  Change,
  EngineAnswer,
  EngineRequest,
  FromEngine,
  Measured,
  Outputs,
  PobValue,
} from '../src/engine/protocol.ts';
import { recordedStart, tellsItsEnd } from './recorded.testkit.ts';

const inRepo = (path: string): string => join(import.meta.dirname, '../../..', path);

export type Vendor = CorpusBuild['vendor'];
/** Asks the engine. `askRaw` sends what no caller with our types can, and answers the message as it came. */
export type Ask = <Op extends EngineRequest['op']>(
  request: Extract<EngineRequest, { readonly op: Op }>,
) => Promise<EngineAnswer<Op>>;

export type AskRaw = (request: unknown) => Promise<unknown>;

/** The process of an engine: its id, and the working set it told with its last answer. */
type EngineProcess = { readonly pid: () => number; readonly workingSetBytes: () => number };

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

/** Hands `use` an engine of one game. Each request stands on its build as loaded, as in production. `added` are Lua files it loads after its own. */
export type WithEngine = <T>(vendor: Vendor, use: Use<T>, added?: readonly string[]) => Promise<T>;
type Use<T> = (ask: Ask, askRaw: AskRaw, engine: EngineProcess) => Promise<T>;

type Engine = {
  /** False while a test uses it, and for good once PoB refused something or a test failed on it: nobody knows its state then (S40 R6). */
  readonly isFree: () => boolean;
  readonly lend: <T>(use: Use<T>) => Promise<T>;
  readonly end: () => Promise<void>;
};

type Start = {
  readonly life: 'test' | 'file';
  readonly added: readonly string[];
  readonly on: On;
};
/** `recorded` = what a real engine answered before is read back. `real` = the test is about the process itself, or holds PoB to the corpus. */
type On = 'recorded' | 'real';

/** The process behind the tests: kept answers or the real one, and its messages one after another. */
const startLine = (vendor: Vendor, { life, added, on }: Start) => {
  const children: ReturnType<typeof spawnTracked>[] = [];
  let waiting = Promise.withResolvers<FromEngine>();
  const startWith = (files: readonly string[]): StartEngine =>
    createNodeStart(inRepo('packages/pob/src/engine/child.ts'), (file, args, options) => {
      // PoB's prints go to the error output, which these tests do not read.
      const child = spawnTracked(process.execPath, [file, ...args, ...files], {
        ...{ ...options, life },
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      children.push(child);
      return child;
    });
  const { send } = (
    on === 'real' ? tellsItsEnd(startWith(added)) : recordedStart(startWith, added)
  )(inRepo(join('vendor', vendor)), {
    onMessage: (message) => {
      waiting.resolve(message);
    },
    onPrinted: (line) => {
      // PoB's own lines go nowhere: this one tells how the engine ended.
      waiting.reject(new Error(line));
    },
    onError: (error) => {
      waiting.reject(error);
    },
    onExit: () => undefined,
  });
  return {
    send,
    next: async (): Promise<FromEngine> => {
      const message = await waiting.promise;
      waiting = Promise.withResolvers<FromEngine>();
      // Nobody waits for an engine that ends between two requests.
      waiting.promise.catch(() => undefined);
      return message;
    },
    pid: (): number => {
      const pid = children[0]?.pid;
      if (pid === undefined || on === 'recorded') {
        throw new Error('no process stands behind recorded answers: take withRealEngine');
      }
      return pid;
    },
    end: async (): Promise<void> => {
      await Promise.all(children.map(async (child) => endTracked(child)));
    },
  };
};

const startEngine = async (vendor: Vendor, how: Start): Promise<Engine> => {
  const { send, next, pid, end } = startLine(vendor, how);
  let id = 0;
  let refused = false;
  let free = true;
  let told = 0;
  const askRaw: AskRaw = async (request) => {
    id += 1;
    send({ id, request: z.custom<EngineRequest>(isObject, 'a request').parse(request) });
    const said = z.object({
      ...{ id: z.literal(id), answer: z.unknown(), workingSetBytes: z.number().optional() },
    });
    const { answer, workingSetBytes = 0 } = said.parse(await next());
    told = workingSetBytes;
    refused ||= !z.object({ ok: z.literal(true) }).safeParse(answer).success;
    return answer;
  };
  const ask: Ask = async <Op extends EngineRequest['op']>(
    request: Extract<EngineRequest, { readonly op: Op }>,
  ) => z.custom<EngineAnswer<Op>>(isObject, 'an answer').parse(await askRaw(request));
  z.object({ ready: z.literal(true) }).parse(await next());
  return {
    isFree: () => free,
    lend: async (use) => {
      free = false;
      const result = await use(ask, askRaw, { pid, workingSetBytes: () => told });
      free = !refused;
      return result;
    },
    end,
  };
};

const inOwn = async <T>(vendor: Vendor, use: Use<T>, start: Omit<Start, 'life'>): Promise<T> => {
  const engine = await startEngine(vendor, { ...start, life: 'test' });
  try {
    return await engine.lend(use);
  } finally {
    await engine.end();
  }
};

/** On an engine of its own that has seen no other build, ended after `use`. */
export const withEngine: WithEngine = async (vendor, use, added = []) =>
  await inOwn(vendor, use, { added, on: 'recorded' });
/** The same on a real process each time, for a test about the process itself. */
export const withRealEngine: WithEngine = async (vendor, use, added = []) =>
  await inOwn(vendor, use, { added, on: 'real' });

/**
 * Engines the tests of one file share, called once at the top of the file. A test takes one nobody uses, of its game and set of
 * added files, and a new one starts when all are taken: one after another they share one, side by side each has its own. One ends
 * after a refusal or a failed test. The child guard ends the last ones.
 */
export const sharedEngine = (on: On = 'recorded'): WithEngine => {
  const held = new Map<string, Set<Engine>>();
  return async (vendor, use, added = []) => {
    const wanted = [vendor, ...added].join('|');
    const engines = held.get(wanted) ?? new Set<Engine>();
    held.set(wanted, engines);
    let engine = [...engines].find((each) => each.isFree());
    if (engine === undefined) {
      engine = await startEngine(vendor, { life: 'file', added, on });
      engines.add(engine);
    }
    try {
      return await engine.lend(use);
    } finally {
      if (!engine.isFree()) {
        engines.delete(engine);
        await engine.end();
      }
    }
  };
};

/** The builds of one game, in the corpus's order. A what-if entry is no build of its own: `whatIfCases` answers those. */
export const plainBuilds = (vendor: Vendor): readonly CorpusBuild[] =>
  corpusBuilds().filter((build) => build.vendor === vendor && build.whatIfOf === undefined);

/** One change of the kinds S41 adds. `build` goes to `xmlOf` and, with the case's id, to `expectedOutputs`. */
type WhatIfCase = { readonly build: string; readonly wanted: Case };

/**
 * Every what-if case of one game, as data.
 * @public The tests of S41's kinds read it.
 */
export const whatIfCases = (vendor: Vendor): readonly WhatIfCase[] =>
  corpusBuilds()
    .filter((build) => build.vendor === vendor && build.whatIfOf !== undefined)
    .flatMap((build) => build.cases.map((wanted) => ({ build: build.id, wanted })));

const buildNamed = (id: string): CorpusBuild => {
  const build = corpusBuilds().find((b) => b.id === id);
  if (build === undefined) {
    throw new Error(`no corpus build ${id}`);
  }
  return build;
};

/** A corpus build's XML: the file itself, or the export code on its first line. */
export const xmlOf = (id: string): string => {
  const text = readFileSync(inRepo(buildNamed(id).file), 'utf8');
  return text.trimStart().startsWith('<')
    ? text
    : inflateSync(Buffer.from(text.split('\n', 1)[0] ?? '', 'base64url')).toString();
};

/**
 * The same as a file `load` reads: a tree of before 1_0 says there that no quest reward was taken, as `load` counts those
 * an older PoB counted and the expected files hold none.
 */
export const fileOf = (id: string): string => {
  const xml = xmlOf(id);
  const off = [
    ...['Act 1ClearfellBeira', 'Act 1FreythornKing In The Mists', 'Act 1Ogham ManorCandlemass'],
    ...['Act 2Spires of DesharSisters of Garukhan Shrine', 'Act 3Azak BogIgnagduk'],
    ...["Act 3Jiquani's MachinariumBlackjaw", 'Act 4Eye of HinekoraSilent Hall'],
    ...['Interlude 2Khari CrossingMolten Shrine', 'Interlude 3Kriar VillageLythara'],
  ].map((name) => `<Input name="quest${name}" boolean="false"/>`);
  return /<Spec\b[^>]*\btreeVersion="0_\d"/u.test(xml)
    ? xml
        .replaceAll(/<Input\b[^>]*\bname="quest[^>]*\/>/gu, '')
        .replace(/<\/Config(?:Set)?>/u, (end) => `${off.join('')}${end}`)
    : xml;
};

/** A value as an expected file holds it. */
export type FileValue = number | string | boolean | null;
export const ValueSchema: z.ZodType<FileValue> = z.union([
  z.number(),
  z.string(),
  z.boolean(),
  z.null(),
]);
// The parts of an expected file these tests read (tools/pob-corpus/src/measurement.ts writes it).
const ExpectedSchema = z.object({
  identity: z.record(z.string(), z.union([ValueSchema, z.array(z.string())])),
  outputs: z.record(z.string(), ValueSchema),
  cases: z.array(
    z.object({
      id: z.string(),
      changed: z.record(z.string(), z.tuple([ValueSchema, ValueSchema])).optional(),
    }),
  ),
  // Read by popups.testkit.ts.
  popups: z.unknown().optional(),
  still: z.unknown().optional(),
});
type Changed = Readonly<Record<string, readonly [FileValue, FileValue]>>;
type Expected = {
  readonly identity: Readonly<Record<string, FileValue | readonly string[]>>;
  readonly outputs: Readonly<Record<string, FileValue>>;
  readonly cases: readonly { readonly id: string; readonly changed?: Changed | undefined }[];
  readonly popups?: unknown;
  readonly still?: unknown;
};

/** The expected file of a corpus build. */
export const expectedOf = (id: string): Expected => {
  const file = inRepo(join('tools/pob-corpus/expected', `${id}.json`));
  const parsed = parseJson(readFileSync(file, 'utf8'), ExpectedSchema, 'Expected');
  if (!parsed.ok) {
    throw new Error(`${file} has another shape`);
  }
  return parsed.value;
};

/** The outputs a corpus case has after its change, and without a case those of the build itself. */
export const expectedOutputs = (id: string, caseId?: string): Outputs => {
  const expected = expectedOf(id);
  return caseId === undefined ? fromFile(expected.outputs) : afterCase(expected, caseId);
};

/** The build with another item text in the item of `slot`, without the rolls PoB wrote beside the old one. */
export const withItem = (
  xml: string,
  { slot, text }: { readonly slot: string; readonly text: string },
): string => {
  // A jewel stands in the tree's list of sockets, by the id of its passive.
  const named = slot.startsWith('Jewel ') ? `nodeId="${slot.slice(6)}"` : `name="${slot}"`;
  const held = [...xml.matchAll(/<(?:Slot|Socket) [^>]*>/g)]
    .map(([tag]) => tag)
    .find((tag) => tag.includes(named) && !tag.includes('itemId="0"'));
  const id = /itemId="(\d+)"/.exec(held ?? '')?.[1];
  const item = new RegExp(String.raw`(<Item [^>]*?\bid="${id ?? 'none'}"[^>]*>)[\s\S]*?(</Item>)`);
  if (!item.test(xml)) {
    throw new Error(`the build wears nothing in ${slot}`);
  }
  return xml.replace(item, (_, open: string, close: string) => `${open}\n${text}\n${close}`);
};

/** The measured value of an answer, or an error that holds the refusal. */
export const measuredOf = (answer: EngineAnswer<'measure'>): Measured => {
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

type Row = readonly [string, PobValue];

// The file writes the three numbers JSON has no form for as texts, and null for an output that is not there.
const rowOf = ([name, value]: readonly [string, FileValue]): readonly Row[] => {
  const special = new Map<FileValue, number>([
    ['inf', Infinity],
    ['-inf', -Infinity],
    ['nan', NaN],
  ]);
  return value === null ? [] : [[name, special.get(value) ?? value]];
};
/** The outputs of an expected file as the engine gives them. */
export const fromFile = (values: Readonly<Record<string, FileValue>>): Outputs =>
  new Map(Object.entries(values).flatMap(rowOf));

/** The outputs after a change of which the file holds only what moved. */
export const changedBy = (outputs: Expected['outputs'], changed: Changed): Expected['outputs'] => ({
  ...outputs,
  ...Object.fromEntries(Object.entries(changed).map(([name, [, value]]) => [name, value])),
});

const TOLERANCE = 1e-9;
const hasSize = (value: PobValue | undefined): value is number => Number.isFinite(value);
// An infinite number equals itself alone: 1e-9 of it would take in every other one.
const isEqual = (a: PobValue | undefined, b: PobValue | undefined): boolean =>
  Object.is(a, b) ||
  (hasSize(a) && hasSize(b) && Math.abs(a - b) <= TOLERANCE * Math.max(Math.abs(a), Math.abs(b)));

/** The outputs that differ by C4. A missing one and a 0 are different. */
export const differentNames = (a: Outputs, b: Outputs): readonly string[] =>
  [...new Set([...a.keys(), ...b.keys()])].filter((name) => !isEqual(a.get(name), b.get(name)));

/** What differs between two sets of outputs, one line each. */
export const outputDifferences = (want: Outputs, got: Outputs): readonly string[] =>
  differentNames(want, got).map(
    (name) => `${name}: expected ${String(want.get(name))}, got ${String(got.get(name))}`,
  );

const identityOf = ({ identity, mainSkill, warnings }: BuildFacts): Expected['identity'] => ({
  pobVersion: identity.pobVersion,
  class: identity.className,
  ascendancy: identity.ascendancy === '' ? 'None' : identity.ascendancy,
  level: identity.level,
  tree: identity.treeVersion,
  passives: identity.passives,
  ascendancyPassives: identity.ascendancyPassives,
  warnings: [...warnings],
  // With no skill the corpus names the bare attack PoB measures, the facts say that there is none.
  ...(mainSkill === null ? {} : { mainSkill: mainSkill.name, weaponSet: mainSkill.weaponSet }),
});

const identityDifferences = (want: Expected['identity'], facts: BuildFacts): readonly string[] =>
  Object.entries(identityOf(facts))
    .map(([name, value]) => [name, JSON.stringify(want[name]), JSON.stringify(value)] as const)
    .filter(([, expected, got]) => expected !== got)
    .map(([name, expected, got]) => `${name}: expected ${expected}, got ${got}`);

// Gems of old PoE1 builds whose names this PoB's `Gems.lua` does not hold: it drops them (S40 R11a). Any other loss is a false alarm.
const GONE_GEMS = [
  { id: 'p1-cospri-coc', gems: ['Blood Magic'] },
  { id: 'p1-perforate', gems: ['Vaal Ancestral Warchief', 'Increased Duration'] },
  { id: 'p1-toxic-rain', gems: ['Increased Duration'] },
] as const;

const lossDifferences = (id: string, { lost }: BuildFacts): readonly string[] => {
  const gems = GONE_GEMS.find((build) => build.id === id)?.gems ?? [];
  const want = JSON.stringify({ gems, items: [], elsewhere: [], mainSkill: null });
  const got = JSON.stringify(lost);
  return got === want ? [] : [`lost: expected ${want}, got ${got}`];
};

/** Loads every build of the game on one engine: each difference from its expected file, with the number of builds. */
export const compareBuilds = async (
  on: WithEngine,
  vendor: Vendor,
): Promise<{ readonly builds: number; readonly wrong: readonly string[] }> =>
  await on(vendor, async (ask) => {
    const wrong: string[] = [];
    for (const { id } of plainBuilds(vendor)) {
      const want = expectedOf(id);
      const got = measuredOf(await ask({ op: 'measure', xml: xmlOf(id), changes: [] }));
      const found = [
        ...identityDifferences(want.identity, got.facts),
        ...lossDifferences(id, got.facts),
        ...outputDifferences(fromFile(want.outputs), got.outputs),
      ];
      wrong.push(...found.map((line) => `${id}: ${line}`));
    }
    return { builds: plainBuilds(vendor).length, wrong };
  });

/** A corpus case as the engine's changes, empty for a kind it has none for. The groups say which skill the file chose, where a case leaves it out. */
export const changesOf = (
  wanted: Case,
  { skillGroups }: Pick<BuildFacts, 'skillGroups'>,
): readonly Change[] => {
  switch (wanted.kind) {
    case 'config':
      return wanted.steps.map((step) => ({ kind: 'config', ...step }));
    case 'main-skill': {
      const { group, skill } = wanted;
      const chosen = skillGroups[group - 1]?.mainActiveSkill ?? 1;
      return [{ kind: 'main-skill', group, skill: skill ?? chosen }];
    }
    case 'flask':
      return [{ kind: 'flask', slot: wanted.slot, on: wanted.on }];
    case 'stage': {
      const { tree, items, skills, config } = wanted;
      return [{ kind: 'stage', tree, items, skills, config }];
    }
    case 'sets':
      return [wanted];
    // The engine has no such change yet (S41), a refused file is a test of its own.
    case 'empty-slot':
    case 'equip-text':
    case 'remove-passive':
    case 'custom-mods':
    case 'refused':
    case 'anoint':
    case 'rune':
    case 'add-passive':
    case 'gem':
    case 'mastery':
    case 'tattoo':
      return [];
  }
};

const afterCase = (expected: Expected, id: string): Outputs => {
  const changed = expected.cases.find((c) => c.id === id)?.changed;
  if (changed === undefined) {
    throw new Error(`the expected file holds no numbers of the case ${id}`);
  }
  return fromFile(changedBy(expected.outputs, changed));
};

/** A changed build as it was stored, with the numbers the change answered. */
export type Stored = { readonly name: string; readonly xml: string; readonly outputs: Outputs };

/** Makes every case of a corpus build the engine has a change for: the differences from the expected file, and what was stored. */
export const compareCases = async (
  on: WithEngine,
  id: string,
): Promise<{ readonly stored: readonly Stored[]; readonly wrong: readonly string[] }> => {
  const { vendor, cases } = buildNamed(id);
  return await on(vendor, async (ask) => {
    const xml = xmlOf(id);
    const expected = expectedOf(id);
    // Only a main skill with no place in its group needs the build read first.
    const skillGroups = cases.some((c) => c.kind === 'main-skill' && c.skill === undefined)
      ? measuredOf(await ask({ op: 'measure', xml, changes: [] })).facts.skillGroups
      : [];
    const wrong: string[] = [];
    const stored: Stored[] = [];
    for (const wanted of cases) {
      const changes = changesOf(wanted, { skillGroups });
      if (changes.length > 0) {
        const got = measuredOf(await ask({ op: 'measure', xml, changes }));
        const found = outputDifferences(afterCase(expected, wanted.id), got.outputs);
        wrong.push(...found.map((line) => `${wanted.id}: ${line}`));
        stored.push({ name: wanted.id, xml: got.xml, outputs: got.outputs });
      }
    }
    return { stored, wrong };
  });
};

/** Loads each stored build on `on`, an engine that made none of them: every output that is not the one the change answered. */
export const compareStored = async (
  on: WithEngine,
  vendor: Vendor,
  stored: readonly Stored[],
): Promise<readonly string[]> =>
  await on(vendor, async (ask) => {
    const wrong: string[] = [];
    for (const { name, xml, outputs } of stored) {
      const again = measuredOf(await ask({ op: 'measure', xml, changes: [] }));
      wrong.push(...outputDifferences(outputs, again.outputs).map((line) => `${name}: ${line}`));
    }
    return wrong;
  });
