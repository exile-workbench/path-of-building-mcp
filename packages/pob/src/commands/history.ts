// How the commands keep the lines of builds: each new build joins its line, each named one counts as used. A line that cannot be kept stops no command: it is logged, and a command that needs the line says so itself.
import type { BuildSource, PobBuild } from '../builds/build.ts';
import { reasonOf } from '../files/json-file.ts';
import { setsState, type JoinedBy } from '../lines/earlier.ts';
import type { LineBuild, LineStore } from '../lines/line-store.ts';

type Joined = Awaited<ReturnType<LineStore['join']>>;

export type History = {
  /** A build came in this way. Its own `source` can be an older one: the first is kept. */
  readonly joined: (build: PobBuild, source: BuildSource) => Promise<void>;
  /** A command named this build. */
  readonly named: (build: PobBuild) => Promise<void>;
  /** The line of a build that counts as used now. One in no line joins by its source. Rejects when the disk does. */
  readonly lineFor: (build: PobBuild) => Promise<Joined>;
};

type HistoryDeps = {
  readonly files: { readonly realPath: (path: string) => string };
  readonly lines: Pick<LineStore, 'join' | 'named'>;
  readonly log: { readonly info: (fields: object) => void };
};

// A text pasted as XML came as a code does: no file and no character to know it by.
const howOf = ({ kind }: BuildSource): JoinedBy => (kind === 'xml' ? 'code' : kind);

export const createHistory = ({ files, lines, log }: HistoryDeps): History => {
  const lineBuild = ({ id, game, label, xml }: PobBuild, source: BuildSource): LineBuild => ({
    ...{ id, game, label, xml },
    file: source.kind === 'file' ? files.realPath(source.path) : null,
  });
  const join = async (build: PobBuild, source: BuildSource): Promise<Joined> => {
    const joining = lineBuild(build, source);
    if (source.kind !== 'change') {
      return lines.join(joining, howOf(source));
    }
    const way = setsState(source.changes) ? 'change' : 'what-if';
    return lines.join(joining, way, source.parent);
  };
  const lineFor: History['lineFor'] = async (build) => {
    const line = await lines.named(lineBuild(build, build.source));
    return line === null ? join(build, build.source) : { ok: true, value: line };
  };
  const logged = async (work: () => Promise<Joined>): Promise<void> => {
    let reason: string | null;
    try {
      const done = await work();
      reason = done.ok ? null : done.error.code;
    } catch (error) {
      reason = reasonOf(error);
    }
    if (reason !== null) {
      log.info({ msg: 'pob.line-not-kept', reason });
    }
  };
  return {
    joined: async (build, source) => logged(async () => join(build, source)),
    named: async (build) => logged(async () => lineFor(build)),
    lineFor,
  };
};
