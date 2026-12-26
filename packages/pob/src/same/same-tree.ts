// What differs in two passive trees: the passives by id, the picks on them, the class and the version (S43 R34). Their jewels are compared as items.
import type { XmlElement } from '../builds/build-id.ts';
import {
  inOtherOrder,
  isBoth,
  namedAttributes,
  pairedBy,
  unnamedIn,
  type Both,
  type Difference,
  type Finding,
  type InSet,
} from './difference.ts';
import { attribute, childNamed, childrenNamed, differingAttributes } from './elements.ts';
import { attributePicks, masteryPicks, numbersOf, weaponSetPassives } from './spec.ts';

const SPEC_WORDS = {
  treeVersion: 'tree version',
  classId: 'class',
  classInternalId: 'class',
  ascendClassId: 'ascendancy',
  ascendancyInternalId: 'ascendancy',
  secondaryAscendClassId: 'second ascendancy',
} as const;

type Picks = ReadonlyMap<string, string>;
type Part = Difference['part'];

const pickFindings = (
  { mine, theirs }: Both<Picks>,
  part: Part,
  set: InSet,
): readonly Difference[] =>
  [...new Set([...mine.keys(), ...theirs.keys()])]
    .filter((passive) => mine.get(passive) !== theirs.get(passive))
    .map((passive) => ({
      part,
      set,
      place: passive,
      what: part === 'passive' ? 'taken' : 'pick',
      mine: mine.get(passive) ?? null,
      theirs: theirs.get(passive) ?? null,
    }));

const ofBoth = (specs: Both<XmlElement>, read: (spec: XmlElement) => Picks): Both<Picks> => ({
  mine: read(specs.mine),
  theirs: read(specs.theirs),
});

const passivesOf = (spec: XmlElement): Picks =>
  new Map(numbersOf(attribute(spec, 'nodes')).map((id) => [id, 'taken']));

type OverrideKind = { readonly name: string; readonly value: string; readonly part: Part };

// The overrides that are an element each. What else such an element holds is told only when its pick is the same.
const overrideFindings = (
  { mine, theirs }: Both<XmlElement>,
  { name, value, part }: OverrideKind,
  set: InSet,
): readonly Finding[] => {
  const path = `Tree/Spec/Overrides/${name}`;
  const { pairs, isMoved } = pairedBy(
    childrenNamed(mine, name),
    childrenNamed(theirs, name),
    (override) => attribute(override, 'nodeId'),
  );
  const found = pairs.flatMap((pair): readonly Finding[] => {
    const place = attribute(pair.mine ?? pair.theirs ?? mine, 'nodeId');
    const [a, b] = [pair.mine, pair.theirs].map((one) => one?.attributes.get(value) ?? null);
    return a === b && isBoth(pair)
      ? unnamedIn({ ...pair, path, where: place })
      : [{ part, set, place, what: 'pick', mine: a ?? null, theirs: b ?? null }];
  });
  return isMoved ? [...found, inOtherOrder(path, set.title)] : found;
};

const OVERRIDES: readonly OverrideKind[] = [
  { name: 'VariantOverride', value: 'effectId', part: 'variant pick' },
  { name: 'Override', value: 'dn', part: 'tattoo' },
] as const;

/** What differs between two trees. The caller compares the titles and the sockets. */
export const treeFindings = (specs: Both<XmlElement>, set: InSet): readonly Finding[] => {
  const path = 'Tree/Spec';
  const where = set.title;
  const words = namedAttributes(specs, SPEC_WORDS, { part: 'tree', set, place: '' });
  const passives = pickFindings(ofBoth(specs, passivesOf), 'passive', set);
  const masteries = pickFindings(ofBoth(specs, masteryPicks), 'mastery pick', set);
  const onSets = pickFindings(ofBoth(specs, weaponSetPassives), 'weapon-set passive', set);
  const attributes = pickFindings(ofBoth(specs, attributePicks), 'attribute pick', set);
  // A part counts as told only when its rule told something: an empty list against none has no pick that differs.
  const told = (findings: readonly Difference[], ...names: readonly string[]): readonly string[] =>
    findings.length > 0 ? names : [];
  // The link holds the same tree once more, and PoB reads it only in a tree without its list of passives.
  const isInLink = [...words, ...passives, ...masteries].length > 0;
  const hasLists = [specs.mine, specs.theirs].every((spec) => spec.attributes.has('nodes'));
  const overrides = {
    mine: childNamed(specs.mine, 'Overrides'),
    theirs: childNamed(specs.theirs, 'Overrides'),
  };
  const isAsMany = (name: string): boolean =>
    childrenNamed(specs.mine, name).length === childrenNamed(specs.theirs, name).length;
  return [
    ...words,
    ...passives,
    ...onSets,
    ...attributes,
    ...masteries,
    ...OVERRIDES.flatMap((kind) => overrideFindings(overrides, kind, set)),
    ...unnamedIn(
      { ...specs, path, where },
      {
        attributes: [
          'title',
          ...Object.keys(SPEC_WORDS),
          ...told(passives, 'nodes'),
          ...told(masteries, 'masteryEffects'),
        ],
        children: [
          ...(isAsMany('Sockets') ? ['Sockets'] : []),
          ...(isInLink && hasLists ? ['URL'] : []),
          ...told(onSets, 'WeaponSet1', 'WeaponSet2', 'WeaponSet3'),
          ...(isAsMany('Overrides') ? ['Overrides'] : []),
        ],
      },
    ),
    ...unnamedIn(
      { ...overrides, path: `${path}/Overrides`, where },
      {
        children: [...OVERRIDES.map(({ name }) => name), ...told(attributes, 'AttributeOverride')],
      },
    ),
  ];
};

/** The passives of two trees that only one of them takes. */
export const takenOnce = ({ mine, theirs }: Both<XmlElement>): ReadonlySet<string> =>
  differingAttributes(mine, theirs).includes('nodes')
    ? new Set(
        pickFindings({ mine: passivesOf(mine), theirs: passivesOf(theirs) }, 'passive', {
          kind: 'tree',
          title: '',
          active: 'yes',
        }).map(({ place }) => place),
      )
    : new Set();
