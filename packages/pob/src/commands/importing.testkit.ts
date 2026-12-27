// A bench whose engine plays the import of a character. Test code only.
import { fakeDoors, type FakeDoors } from '../doors/doors.testkit.ts';
import type { BuildFacts, EngineRequest } from '../engine/protocol.ts';
import type { HisSkill } from '../engine/squire-facts.ts';
import { bench, twoSetsWorld, xmlOf, type Bench } from './commands.testkit.ts';

export const NAME: string = 'Character1';
export const CHARACTER: { readonly character: string; readonly game: 'poe2' } = {
  character: NAME,
  game: 'poe2',
} as const;
const HASH = '0123456789abcdef0123456789abcdef01234567';

/** A build whose character PoB knows again by the hash of its name. */
export const ofCharacter = (tag: string, hash: string = HASH): string =>
  xmlOf('poe2', tag).replace(
    '</PathOfBuilding2>',
    `<Import lastCharacterHash="${hash}"/></PathOfBuilding2>`,
  );

type Importing = Bench & {
  readonly asked: FakeDoors['asked'];
  /** The engine imports from now on. */
  readonly answer: () => void;
  /** What it makes of the character from now on. */
  readonly becomes: (xml: string) => void;
  /** From now on each request `when` takes ends as one PoB gave no answer on in time, or as one it refused. */
  readonly breaks: (when: (request: EngineRequest) => boolean, code?: 'refused-by-pob') => void;
  /** Each request `when` takes waits from now on, until `go`. `reached` = the first of them came. */
  readonly holds: (when: (request: EngineRequest) => boolean) => {
    readonly reached: Promise<undefined>;
    readonly go: () => void;
  };
};

/** A bench whose engine imports a character when the test says so. */
export const importing = (
  doors: FakeDoors = fakeDoors(),
  own: Partial<BuildFacts> = {},
  hisSkill?: HisSkill,
): Importing => {
  const world = twoSetsWorld(own);
  const { facts, outputs } = world.state;
  const engine = Promise.withResolvers<undefined>();
  const made = { xml: ofCharacter('imported') };
  type When = (request: EngineRequest) => boolean;
  type Code = 'engine-timeout' | 'refused-by-pob';
  const broken: { when: When; code: Code } = {
    when: () => false,
    code: 'engine-timeout',
  };
  const held: { when: When } = { when: () => false };
  const [reached, gate] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const his = hisSkill === undefined ? {} : { hisSkill };
  const t = bench({
    world,
    doors: doors.port,
    before: async (request) => {
      if (broken.when(request)) {
        return { ok: false, code: broken.code, message: 'no answer in 60 s', printed: [] };
      }
      if (held.when(request)) {
        reached.resolve(undefined);
        await gate.promise;
      }
      if (request.op !== 'import') {
        return null;
      }
      await engine.promise;
      const value = { xml: made.xml, facts, outputs, writesRefused: 0, ...his };
      return { ok: true, value: { ...value, placed: [], unknownGems: [], unusable: [] } };
    },
  });
  return {
    ...t,
    asked: doors.asked,
    answer: () => {
      engine.resolve(undefined);
    },
    becomes: (xml) => {
      made.xml = xml;
    },
    breaks: (when, code: Code = 'engine-timeout') => {
      Object.assign(broken, { when, code });
    },
    holds: (when) => {
      held.when = when;
      return {
        reached: reached.promise,
        go: () => {
          gate.resolve(undefined);
        },
      };
    },
  };
};
