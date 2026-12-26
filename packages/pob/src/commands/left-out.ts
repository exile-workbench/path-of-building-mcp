// What a load left out of the numbers (S40 AC8, AC53), and when that is so much that the build is refused.
import { lostItemText } from '../answers/headline.ts';
import { plainText } from '../answers/value.ts';
import type { BuildFacts, Lost } from '../engine/protocol.ts';
import { refuse } from './command.ts';
import { elsewhereText } from './lost-since.ts';
import { firstOf, listOf } from './words.ts';

const IDS_SHOWN = 40;

const idsText = (ids: readonly number[]): string => firstOf(ids.map(String), IDS_SHOWN);

type Refused = ReturnType<typeof refuse>;

/** What the file holds and the calculation does not. */
type LeftOut = {
  /** False = the text names no passive by id, as a tree saved only as a link: what it lost cannot be counted. */
  readonly passivesCounted: boolean;
  readonly unknownPassives: readonly number[];
  /** Known to the tree, asked by the file, and not allocated after the load. */
  readonly droppedPassives: readonly number[];
  readonly unreadLines: number;
  readonly gems: Lost['gems'];
  readonly items: Lost['items'];
  readonly elsewhere: Lost['elsewhere'];
};

type Counted = Pick<BuildFacts, 'passives' | 'items' | 'lost'>;

export const leftOutOf = ({ passives, items, lost }: Counted): LeftOut => {
  const allocated = new Set(passives.allocated.map(({ id }) => id));
  const unknown = new Set(passives.unknown);
  return {
    passivesCounted: passives.asked.length > 0,
    unknownPassives: passives.unknown,
    droppedPassives: passives.asked.filter((id) => !allocated.has(id) && !unknown.has(id)),
    unreadLines: items.flatMap(({ lines }) => lines).filter(({ understood }) => !understood).length,
    ...{ gems: lost.gems, items: lost.items, elsewhere: lost.elsewhere },
  };
};

/** Whether the numbers of the active sets lack anything the text names. */
export const lacksSomething = (left: LeftOut): boolean =>
  left.unreadLines > 0 ||
  [left.unknownPassives, left.droppedPassives, left.gems, left.items].some(
    (each) => each.length > 0,
  );

const lostItemsRow = (
  items: Lost['items'],
  why: Lost['items'][number]['why'],
  words: string,
): readonly string[] => {
  const these = items.filter((item) => item.why === why);
  return these.length === 0
    ? []
    : [
        `- ${String(these.length)} items PoB ${words}, they give nothing: ${these.map(lostItemText).join('; ')}`,
      ];
};

export const leftOutRows = (facts: BuildFacts): readonly string[] => {
  const { passivesCounted, unknownPassives, droppedPassives, ...rest } = leftOutOf(facts);
  const { unreadLines, gems, items, elsewhere } = rest;
  const rows = [
    ...(passivesCounted
      ? []
      : [
          '- not known how many passives: the active tree names none by its id, it is empty or was saved only as a link, so what PoB took of it could not be counted',
        ]),
    ...(unknownPassives.length === 0
      ? []
      : [
          `- ${String(unknownPassives.length)} passives this PoB's tree does not hold, by id: ${idsText(unknownPassives)}`,
        ]),
    ...(droppedPassives.length === 0
      ? []
      : [
          `- ${String(droppedPassives.length)} passives PoB knows and did not allocate: they give nothing in the numbers below, and PoB does not say why. The tree in Path of Building shows whether a path to them is missing. By id: ${idsText(droppedPassives)}`,
        ]),
    ...(gems.length === 0
      ? []
      : [
          `- ${String(gems.length)} gems PoB does not know, they give nothing: ${listOf(gems.map(plainText))}`,
        ]),
    ...lostItemsRow(items, 'unread', 'could not read'),
    ...lostItemsRow(items, 'not worn', 'read and did not put on'),
    ...(elsewhere.length === 0
      ? []
      : [
          `- ${String(elsewhere.length)} items PoB could not read in sets that are not active, they give nothing there: ${elsewhereText(facts)}`,
        ]),
    ...(unreadLines === 0
      ? []
      : [
          `- ${String(unreadLines)} item lines PoB does not understand, they count for nothing: \`show\` with part \`items\` marks them`,
        ]),
  ];
  return rows.length === 0
    ? [
        'Left out by the load: nothing. Every passive, gem and item of the active sets is in, every item of the other sets can be read, and every item line of the active set is understood',
      ]
    : ['Left out by the load, not in the numbers:', ...rows];
};

/** AC8: a build that lost most of its passives has numbers of no use. */
export const passivesRefusal = (
  id: string,
  { passives, sets, lost: dropped }: BuildFacts,
): Refused | null => {
  const { asked, unknown } = passives;
  const lost = leftOutOf({ passives, items: [], lost: dropped });
  const held = asked.length - lost.droppedPassives.length - unknown.length;
  if (held * 2 >= asked.length) {
    return null;
  }
  return refuse(
    'bad-build',
    `Build ${id} was not loaded: of the ${String(asked.length)} passives its active tree lists PoB holds ${String(held)} after the load, fewer than half, so every number would be wrong. ${String(unknown.length)} of them are unknown to this PoB.`,
    sets.trees.all.length > 1
      ? 'another stage may have a tree this PoB knows: save the build in Path of Building on that tree and load it again'
      : 'open the build in Path of Building, convert its tree to the newest version, save and load it again',
  );
};

/** AC53: with the gem of the main skill unknown PoB measures another skill of the group as if it were that one. */
export const mainSkillRefusal = (id: string, { lost, mainSkill }: BuildFacts): Refused | null => {
  if (lost.mainSkill === null || lost.mainSkill.known) {
    return null;
  }
  const taken = mainSkill === null ? 'no skill' : mainSkill.name;
  return refuse(
    'bad-build',
    `Build ${id} was not loaded: its main skill "${plainText(lost.mainSkill.name)}" is a gem this PoB does not know, and PoB would measure ${taken} in its place.`,
    'pick a main skill this PoB knows in Path of Building, save the build and load it again; a gem newer than this PoB has to wait for its update',
  );
};
