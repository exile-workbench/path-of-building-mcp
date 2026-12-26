// The guide's own item beside the ones that are tried (S41 R37, S43 R42, R43): where it comes from, who may leave it out, and what is said first when it is missing.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { AskedChange } from '../changes/change.ts';
import type { Candidate } from './measure.ts';
import type { Row } from './row.ts';

/** The guide's items of a slot as candidates named `guide`, every one of a kind with several places, or why there is none. */
export type GuideRows = (
  build: Pick<PobBuild, 'id' | 'game'>,
  slot: string,
) => Promise<Result<readonly Candidate[], string>>;

type GuideAsk = {
  readonly build: Parameters<GuideRows>[0];
  /** The slots a thing to buy is tried in. */
  readonly slots: readonly string[];
  /** The caller's `skip_guide`: why the guide's item is left out, in words. */
  readonly skip?: string;
};

export type GuidePlan = {
  /** For `measure`, as its `guide`. */
  readonly candidates: readonly Candidate[];
  /** What the answer says before anything else. */
  readonly first: readonly string[];
};

export type Guide = {
  /** One source. Until it is registered nothing is measured and nothing is said. */
  readonly registerGuide: (rows: GuideRows) => void;
  readonly planOf: (ask: GuideAsk) => Promise<Result<GuidePlan, Refusal>>;
};

/** The slots of the items that come by text or by a handle: the ones a player would buy. An `i` id is an item he has. */
export const slotsToBuy = (changes: readonly AskedChange[]): readonly string[] => [
  ...new Set(
    changes.flatMap((change) =>
      change.kind === 'item' && ('text' in change || !change.id.startsWith('i'))
        ? [change.slot]
        : [],
    ),
  ),
];

const oneLine = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim();

/** The first lines of an answer once the guide's rows are measured: one that has no numbers says why. */
export const guideLines = (
  { first }: Pick<GuidePlan, 'first'>,
  rows: readonly Row[],
): readonly string[] => [
  ...first,
  ...rows.flatMap(({ reason }) =>
    reason === null ? [] : [`The guide's item was not measured: ${reason.message}`],
  ),
];

export const createGuide = (): Guide => {
  let source: GuideRows | null = null;
  return {
    registerGuide: (rows) => {
      if (source !== null) {
        throw new Error('the guide is registered already');
      }
      source = rows;
    },
    planOf: async ({ build, slots, skip }) => {
      const why = skip === undefined ? null : oneLine(skip);
      if (why === '') {
        const message =
          '`skip_guide` is empty: it takes the reason in words. Nothing was measured.';
        return { ok: false, error: { code: 'bad-arguments', message } };
      }
      if (source === null || slots.length === 0) {
        return { ok: true, value: { candidates: [], first: [] } };
      }
      if (why !== null) {
        const first = [`The guide's item was left out by the caller: ${why}`];
        return { ok: true, value: { candidates: [], first } };
      }
      const rowsIn = source;
      const found = await Promise.all(slots.map(async (slot) => rowsIn(build, slot)));
      return {
        ok: true,
        value: {
          candidates: found.flatMap((each) => (each.ok ? each.value : [])),
          // No guide at all is one reason for every slot (S43 R43).
          first: [...new Set(found.flatMap((each) => (each.ok ? [] : [oneLine(each.error)])))].map(
            (reason) => `The guide's row is missing: ${reason}`,
          ),
        },
      };
    },
  };
};
