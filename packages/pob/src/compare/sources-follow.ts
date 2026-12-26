// An assumption goes with the only item that gives it (S41 R18, T6.2): the changes a row is measured with, and what to say of it.
import type { Game } from '@exile-workbench/contracts';
import { listOf } from '../commands/words.ts';
import { offValue } from '../config/off-value.ts';
import { assumptionsOf } from '../config/sources.ts';
import type { Assumption, FoundSource } from '../config/sources.ts';
import type {
  BuildFacts,
  Change,
  ConfigOption,
  EquippedItem,
  SkillGroup,
} from '../engine/protocol.ts';
import { itemTitle } from './breaks.ts';

export type Followed = {
  /** The caller's changes, with the assumptions that lose their source turned off behind them. */
  readonly changes: readonly Change[];
  /** For `assumed` of the row. */
  readonly assumed: readonly string[];
};

type Asked = {
  readonly game: Game;
  /** The build before the changes. */
  readonly facts: BuildFacts;
  readonly options: readonly ConfigOption[];
};

// `{range:0.5}(10-20)% ...`: PoB reads the roll later, whether a line gives a state does not depend on it.
const plainLine = (line: string): string =>
  line
    .replaceAll(/\{[^{}]*\}/g, '')
    .replaceAll(/\(([\d.]+)-[\d.]+\)/g, '$1')
    .trim();

// A unique of PoB's own list holds the lines of all its variants, and one of them is the item.
const linesOf = (text: string): readonly string[] => {
  const chosen = /^Selected Variant: (\d+)/m.exec(text)?.[1];
  return text.split(/\r?\n/).filter((line) => {
    const variants = /\{variant:([\d,]+)\}/.exec(line)?.[1];
    return variants === undefined || chosen === undefined || variants.split(',').includes(chosen);
  });
};

/** The item of a text as far as a source is looked for in it: its lines, each as it reads. */
const itemOf = (worn: EquippedItem | undefined, slot: string, text: string): EquippedItem => ({
  ...{ id: '', text, name: '', base: 'the new item', rarity: '', type: '', subType: null },
  ...{ tags: [], itemLevel: null, quality: null, sockets: [], jewelSockets: 0, states: [] },
  ...{ influences: [], requires: { level: 0, str: 0, dex: 0, int: 0 }, weapon: null },
  slot,
  use: worn?.use ?? 'on',
  useCause: null,
  lines: linesOf(text)
    .map(plainLine)
    .map((line) => ({ text: line, section: 'explicit', understood: true, marks: [] })),
});

const isGrantedBy = ({ grantedBy }: SkillGroup, item: EquippedItem): boolean =>
  grantedBy !== null &&
  // PoB puts the words of its affixes around the base of a magic item.
  (grantedBy === itemTitle(item) || (item.name === '' && grantedBy.includes(item.base)));

/** The facts with the items swapped, as far as they can be known before PoB measured it. */
const swapped = (facts: BuildFacts, changes: readonly Change[]): BuildFacts =>
  changes.reduce<BuildFacts>((now, change) => {
    if (change.kind !== 'item' && change.kind !== 'empty') {
      return now;
    }
    const { slot } = change;
    const worn = now.items.find((item) => item.slot === slot);
    const isGone = (other: string): boolean =>
      other === slot ||
      (change.kind === 'empty' && other.startsWith(`${slot} `) && /Socket \d+$/.test(other));
    const left = now.items.filter((item) => !isGone(item.slot));
    const stays = (group: SkillGroup): boolean =>
      worn === undefined ||
      !isGrantedBy(group, worn) ||
      left.some((item) => isGrantedBy(group, item));
    return {
      ...now,
      items: change.kind === 'item' ? [...left, itemOf(worn, slot, change.text)] : left,
      flasks: now.flasks.filter((flask) => flask.slot !== slot),
      skillGroups: now.skillGroups.filter(stays),
    };
  }, facts);

const inUse = (
  { sources, forbiddenBy }: Assumption,
  certainty: FoundSource['certainty'],
): readonly FoundSource[] =>
  forbiddenBy === null
    ? sources.filter((source) => source.off === null && source.certainty === certainty)
    : [];

const sourceWords = (sources: readonly FoundSource[]): string =>
  listOf([...new Set(sources.map(({ name, where }) => `${name} in ${where}`))]);

const NOTHING: Followed = { changes: [], assumed: [] } as const;
const onlySaid = (text: string): Followed => ({ changes: [], assumed: [text] });

/** One assumption before and after the swap. An absent one is off and has no source. */
const follow = (
  option: ConfigOption,
  was: Assumption | undefined,
  now: Assumption | undefined,
): Followed => {
  const title = `"${option.label}" (${option.name})`;
  if (was === undefined || was.value === null) {
    return now?.state === 'under-credited' && was?.state !== 'under-credited'
      ? onlySaid(
          `${title} is off and measured off, though ${sourceWords(inUse(now, 'gives'))} gives it. To count it, turn it on with a "config" change in the same list`,
        )
      : NOTHING;
  }
  const [gave, mayGive] = [inUse(was, 'gives'), inUse(was, 'maybe')];
  const left = now === undefined ? [] : [...inUse(now, 'gives'), ...inUse(now, 'maybe')];
  const gives = now === undefined ? [] : inUse(now, 'gives');
  if (gives.length > 0 || gave.length + mayGive.length === 0) {
    return NOTHING;
  }
  if (gave.length === 0) {
    return left.length > 0
      ? NOTHING
      : onlySaid(`${title} stays on, though what may have given it goes: ${sourceWords(mayGive)}`);
  }
  if (left.length > 0) {
    return onlySaid(
      `${title} stays on: ${sourceWords(gave)} goes, and only ${sourceWords(left)} is left, which may give it`,
    );
  }
  const off = offValue(option);
  if (off === was.value) {
    return onlySaid(
      `${title} has lost its source, ${sourceWords(gave)}, and PoB has no "off" for it`,
    );
  }
  const forbidden = now?.forbiddenBy ?? null;
  const why =
    forbidden === null
      ? `its only source, ${sourceWords(gave)}, goes with the change`
      : `${forbidden.name} takes it away ("${forbidden.line ?? ''}")`;
  return {
    changes: [{ kind: 'config', option: option.name, value: off }],
    assumed: [`${title} is measured off: ${why}`],
  };
};

/**
 * What to measure in place of `changes`. Only items are followed, with the skills they grant. An option the caller sets
 * himself is his, and with a whole set switched nothing can be said before PoB has it.
 */
export const followSources = (
  { game, facts, options }: Asked,
  changes: readonly Change[],
): Followed => {
  const isSwap = changes.some(({ kind }) => kind === 'item' || kind === 'empty');
  if (!isSwap) {
    return { changes, assumed: [] };
  }
  if (changes.some(({ kind }) => kind === 'stage' || kind === 'sets')) {
    const text =
      'Not checked whether what is counted as true keeps its source: a whole set is switched too';
    return { changes, assumed: [text] };
  }
  const own = new Set(changes.map((change) => (change.kind === 'config' ? change.option : null)));
  const byOption = (from: BuildFacts): ReadonlyMap<string, Assumption> =>
    new Map(
      assumptionsOf(game, from, options).flatMap((each) =>
        each.subject.kind === 'config' ? [[each.subject.option, each] as const] : [],
      ),
    );
  const [before, after] = [byOption(facts), byOption(swapped(facts, changes))];
  const followed = options
    .filter(({ name }) => !own.has(name))
    .map((option) => follow(option, before.get(option.name), after.get(option.name)));
  return {
    changes: [...changes, ...followed.flatMap((each) => each.changes)],
    assumed: followed.flatMap((each) => each.assumed),
  };
};
