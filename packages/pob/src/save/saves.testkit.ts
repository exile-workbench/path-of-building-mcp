// The commands `save` and `export` over the disk in memory, with the real stores and an engine that answers a corpus build's numbers for every text. Test code only.
import { PobRunAnswerSchema } from '@exile-workbench/contracts/pob';
import { corpusState } from '../answers/answers.testkit.ts';
import type { CommandAnswer } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import { buildId } from '../builds/build-id.ts';
import type { Call, Command } from '../commands/command.ts';
import { bench } from '../commands/commands.testkit.ts';
import { inCommonOf } from '../commands/in-common.ts';
import { fakePool } from '../commands/pool.testkit.ts';
import { createStores } from '../commands/stores.ts';
import type { EngineReply } from '../engine/ask.ts';
import type { EngineRequest, Outputs, PobValue } from '../engine/protocol.ts';
import type { LineStore } from '../lines/line-store.ts';
import { DATA, MemoryDisk } from './disk.testkit.ts';
import type { SaveRules } from './name.ts';
import type { BuildSaves } from './types.ts';

export const BUILDS = 'D:\\Builds' as const;

/** 14.12.2026, 05:22:07 UTC. */
const NOW_MS = 1_797_225_727_000;

/** A PoE2 build's text: `inside` is whatever the case needs in it. */
export const textWith = (tag: string, inside = ''): string =>
  `<PathOfBuilding2><Build targetVersion="0_1" tag="${tag}"/>${inside}</PathOfBuilding2>`;

type Held = Partial<Pick<PobBuild, 'label' | 'source' | 'fileStamp'>> & {
  /** Of the kept measurement: this PoB when absent, null = the build was never measured. */
  readonly pin?: string | null;
};

export type SavesBench = {
  readonly disk: MemoryDisk;
  readonly call: Call;
  readonly lines: LineStore;
  readonly saves: BuildSaves;
  /** What the engine answers for a text, and what is kept of a held build. */
  readonly outputs: Outputs;
  /** The outputs the engine reads another value of from now on. */
  readonly moved: Map<string, PobValue>;
  /** What its engine does. */
  readonly answerTo: (request: EngineRequest) => Promise<EngineReply>;
  readonly hold: (xml: string, held?: Held) => Promise<string>;
  /** Runs a command and checks that its answer fits the wire. */
  readonly run: (command: Command, args: unknown) => Promise<CommandAnswer>;
  /** The text of an answer, or the code, the sentence and the hint of a refusal. */
  readonly text: (command: Command, args: unknown) => Promise<string>;
};

export const savesBench = (
  disk: MemoryDisk = new MemoryDisk(),
  buildsFolder: string | null = BUILDS,
  saveRules?: SaveRules,
): SavesBench => {
  const { outputs, facts, versions } = corpusState('p2-made-two-sets');
  const moved = new Map<string, PobValue>();
  const answerTo: SavesBench['answerTo'] = async (request) => {
    await Promise.resolve();
    if (request.op !== 'measure') {
      throw new Error(`the bench plays no ${request.op}`);
    }
    const now = new Map([...outputs, ...moved]);
    return { ok: true, value: { xml: request.xml, outputs: now, facts, writesRefused: 0 } };
  };
  const { deps } = bench({ engines: fakePool(answerTo) });
  const stores = createStores({
    files: {
      ...{ ...disk.files, writeBytes: disk.files.writeFlushed },
      readRange: async (path, start, length) =>
        (await disk.files.readBytes(path)).subarray(start, start + length),
    },
    ...{ dataDir: DATA, clock: { nowMs: () => NOW_MS }, log: deps.log },
    wait: async () => Promise.resolve(),
    buildsFolders: { poe1: null, poe2: buildsFolder },
    saveRules,
  });
  const { builds, lines, saves } = stores;
  const call: Call = {
    ...inCommonOf({ ...deps, ...stores }),
    signal: new AbortController().signal,
  };
  const run: SavesBench['run'] = async (command, args) =>
    PobRunAnswerSchema.parse(await command.run(args, call));
  return {
    ...{ disk, call, lines, saves, outputs, moved, answerTo, run },
    hold: async (xml, { pin = versions.commit, ...over } = {}) => {
      const plain = { label: 'a test build', source: { kind: 'xml' }, fileStamp: null } as const;
      const { id } = await builds.put({ ...plain, ...over, id: buildId(xml), game: 'poe2', xml });
      if (pin !== null) {
        await builds.setMeasured(id, { pin, outputs });
      }
      return id;
    },
    text: async (command, args) => {
      const answer = await run(command, args);
      return answer.ok
        ? answer.text
        : `${answer.code}: ${answer.message}\nhint: ${answer.hint ?? 'none'}`;
    },
  };
};
