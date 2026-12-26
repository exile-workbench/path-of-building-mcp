// The guide's items of a slot as candidates beside those a player would buy (S43 R42, AC33, AC63): read from the text the line keeps, so a guide whose build was removed still counts.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { plainText } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import type { BuildFacts, EquippedItem } from '../engine/protocol.ts';
import type { LineStore } from '../lines/line-store.ts';
import type { GuideRows } from '../measure/guide.ts';
import type { Candidate } from '../measure/measure.ts';

type GuideRowsDeps = {
  readonly lines: Pick<LineStore, 'lineOf' | 'guide'>;
  /** Reads a text as PoB does. Its signal is its owner's: a row is asked for with none. */
  readonly factsOf: (
    build: Pick<PobBuild, 'id' | 'game' | 'xml'>,
  ) => Promise<Result<BuildFacts, Refusal>>;
};

/** The kinds that have several places: a guide's item of any of them can go into the one that is asked. */
const MANY = /^(Ring|Charm|Flask|Jewel) \d+$/u;

// PoE2 has one flask for life and one for mana, each in a slot of its own.
const kindOf = (slot: string, game: Game): string | null => {
  const kind = MANY.exec(slot)?.[1] ?? null;
  return kind === 'Flask' && game === 'poe2' ? null : kind;
};

const itemName = ({ name, base }: EquippedItem): string =>
  plainText(name === '' ? base : `${name}, ${base}`);

const candidate = (item: EquippedItem, slot: string): Candidate => ({
  name: 'guide',
  changes: [{ kind: 'item', slot, text: item.text, carry: [] }],
  marks: [item.slot === slot ? itemName(item) : `${itemName(item)}, in ${item.slot} of the guide`],
});

/** For S41's `registerGuide`. One request reads a guide once for all slots of a call and for the next calls. */
export const createGuideRows = ({ lines, factsOf }: GuideRowsDeps): GuideRows => {
  let last: { readonly xml: string; readonly facts: ReturnType<typeof factsOf> } | null = null;
  const readOnce = async (build: Parameters<typeof factsOf>[0]): ReturnType<typeof factsOf> => {
    if (last?.xml !== build.xml) {
      last = { xml: build.xml, facts: factsOf(build) };
    }
    const mine = last;
    const forget = (): void => {
      last = last === mine ? null : last;
    };
    try {
      const facts = await mine.facts;
      if (!facts.ok) {
        forget();
      }
      return facts;
    } catch (error) {
      forget();
      throw error;
    }
  };
  return async ({ id, game }, asked) => {
    const line = await lines.lineOf(id);
    const guide = line === null ? ({ kind: 'none' } as const) : await lines.guide(line);
    if (guide.kind === 'none') {
      return { ok: false, error: 'no guide is set for this build, `guide` sets one' };
    }
    if (guide.kind !== 'held') {
      const why = `the file ${guide.file} of the build's line gives none: ${guide.reason}`;
      return { ok: false, error: `whether a guide is set is not known, ${why}` };
    }
    const { id: guideId, label, stage, xml } = guide.value;
    const facts = await readOnce({ id: guideId, game, xml });
    if (!facts.ok) {
      const error = `the guide ${guideId} "${plainText(label)}" was not read: ${facts.error.message}`;
      return { ok: false, error };
    }
    const { items } = facts.value;
    const slot = asked.trim();
    const kind = kindOf(slot, game);
    const found = items.filter((item) =>
      kind === null ? item.slot === slot : kindOf(item.slot, game) === kind,
    );
    const where = stage === null ? '' : ` at stage ${plainText(stage)}`;
    return found.length === 0
      ? { ok: false, error: `the guide has nothing in ${slot}${where}` }
      : { ok: true, value: found.map((item) => candidate(item, slot)) };
  };
};
