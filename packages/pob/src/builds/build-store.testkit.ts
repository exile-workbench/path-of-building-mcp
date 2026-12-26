// Test kit of the builds folder: its files in memory, with the disk calls that fail, and the builds a test puts there. Test code only.
import { buildId } from './build-id.ts';
import { createBuildStore, type BuildFiles, type BuildStore } from './build-store.ts';

const DIR = 'D:\\data\\pob\\builds';

const failure = (code: string): Error => Object.assign(new Error(`${code}: planted`), { code });

export type Memory = {
  readonly files: BuildFiles;
  /** By file name. */
  readonly held: Map<string, string>;
  /** The disk calls that fail from now on, as `<call> <file name>` with the error code. */
  readonly failing: Map<string, string>;
};

// Every call gives its turn away once, so two calls that are not kept apart meet in the middle.
export const memory = (planted: Readonly<Record<string, string>> = {}): Memory => {
  const held = new Map(Object.entries(planted));
  const failing = new Map<string, string>();
  const nameOf = (path: string): string => path.slice(DIR.length + 1);
  const call = async (what: string, path: string): Promise<string> => {
    await Promise.resolve();
    const name = nameOf(path);
    const code = failing.get(`${what} ${name}`);
    if (code !== undefined) {
      throw failure(code);
    }
    return name;
  };
  const textOf = (name: string): string => {
    const text = held.get(name);
    if (text === undefined) {
      throw failure('ENOENT');
    }
    return text;
  };
  return {
    held,
    failing,
    files: {
      makeDir: async (path) => {
        await call('makeDir', path);
      },
      listNames: async (path) => {
        await call('listNames', path);
        return [...held.keys()];
      },
      readBytes: async (path) => Buffer.from(textOf(await call('readBytes', path)), 'latin1'),
      writeBytes: async (path, bytes) => {
        held.set(nameOf(path), '');
        held.set(await call('writeBytes', path), Buffer.from(bytes).toString('latin1'));
      },
      replaceFile: async (from, to) => {
        const text = textOf(await call('replaceFile', from));
        held.set(nameOf(to), text);
        held.delete(nameOf(from));
      },
      removeFile: async (path) => {
        held.delete(await call('removeFile', path));
      },
    },
  };
};

export const storeOver = ({ files }: Memory, startMs = 1000): BuildStore => {
  const clock = { ms: startMs };
  const nowMs = (): number => {
    clock.ms += 1;
    return clock.ms;
  };
  return createBuildStore({ files, dir: DIR, clock: { nowMs } });
};

export const xmlOf = (level: number, notes: string = ''): string =>
  `<PathOfBuilding><Build level="${String(level)}"/><Notes>${notes}</Notes></PathOfBuilding>`;
export type Given = Parameters<BuildStore['put']>[0];
export const given = (level: number, more: Partial<Given> = {}): Given => ({
  game: 'poe1',
  label: `build ${String(level)}`,
  source: { kind: 'xml' },
  xml: xmlOf(level),
  id: buildId(more.xml ?? xmlOf(level)),
  fileStamp: null,
  ...more,
});
export const fileOf = (level: number): string => `${buildId(xmlOf(level))}.json`;
