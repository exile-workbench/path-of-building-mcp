// A bench whose engine plays the import of a character. Test code only.
import { fakeDoors, type FakeDoors } from '../doors/doors.testkit.ts';
import type { BuildFacts, EngineRequest } from '../engine/protocol.ts';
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
  /** From now on each request `when` takes ends as one PoB gave no answer on in time. */
  readonly breaks: (when: (request: EngineRequest) => boolean) => void;
};

/** A bench whose engine imports a character when the test says so. */
export const importing = (
  doors: FakeDoors = fakeDoors(),
  own: Partial<BuildFacts> = {},
): Importing => {
  const world = twoSetsWorld(own);
  const { facts, outputs } = world.state;
  const engine = Promise.withResolvers<undefined>();
  const made = { xml: ofCharacter('imported') };
  const broken: { when: (request: EngineRequest) => boolean } = { when: () => false };
  const t = bench({
    world,
    doors: doors.port,
    before: async (request) => {
      if (broken.when(request)) {
        return { ok: false, code: 'engine-timeout', message: 'no answer in 60 s', printed: [] };
      }
      if (request.op !== 'import') {
        return null;
      }
      await engine.promise;
      const value = { xml: made.xml, facts, outputs, writesRefused: 0 };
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
    breaks: (when) => {
      broken.when = when;
    },
  };
};
