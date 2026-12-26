// What one passive tree of a build's XML holds, as maps and lists by passive id, and the items its places name.
import { elementsOf, type XmlElement } from '../builds/build-id.ts';
import { attribute, childNamed, childrenNamed } from './elements.ts';

/** The items by the id a slot or a socket names them with. */
export const itemsById = (root: XmlElement): ReadonlyMap<string, XmlElement> =>
  new Map(
    childrenNamed(childNamed(root, 'Items'), 'Item').map((item) => [attribute(item, 'id'), item]),
  );

/** PoB's name of the slot that is a passive's socket. */
export const jewelSlot = (passive: string): string => `Jewel ${passive}`;

/** The sockets that name an item, by their passive. PoB saves an empty one as 0. */
export const socketsOf = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    childrenNamed(spec, 'Sockets')
      .flatMap(elementsOf)
      .map((socket) => [attribute(socket, 'nodeId'), attribute(socket, 'itemId')] as const)
      .filter(([, item]) => item !== '0' && item !== ''),
  );

/** Each place of any set or tree that names an item, with the item's id. */
export const placesOf = (
  root: XmlElement,
): readonly { readonly slot: string; readonly item: string }[] => {
  const section = childNamed(root, 'Items');
  const slots = [section, ...childrenNamed(section, 'ItemSet')]
    .flatMap((set) => childrenNamed(set, 'Slot'))
    .map((slot) => ({ slot: attribute(slot, 'name'), item: attribute(slot, 'itemId') }));
  const sockets = childrenNamed(childNamed(root, 'Tree'), 'Spec')
    .flatMap((spec) => [...socketsOf(spec)])
    .map(([passive, item]) => ({ slot: jewelSlot(passive), item }));
  return [...slots, ...sockets];
};

export const numbersOf = (list: string): readonly string[] => [...new Set(list.match(/\d+/gu))];

const overridesNamed = (spec: XmlElement, name: string): readonly XmlElement[] =>
  childrenNamed(spec, 'Overrides').flatMap((overrides) => childrenNamed(overrides, name));

/** PoE2: the attribute each travel passive gives. */
export const attributePicks = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    overridesNamed(spec, 'AttributeOverride').flatMap((picks) => [
      ...numbersOf(attribute(picks, 'strNodes')).map((id) => [id, 'Strength'] as const),
      ...numbersOf(attribute(picks, 'dexNodes')).map((id) => [id, 'Dexterity'] as const),
      ...numbersOf(attribute(picks, 'intNodes')).map((id) => [id, 'Intelligence'] as const),
      ...childrenNamed(picks, 'other').map(
        (other) => [attribute(other, 'id'), attribute(other, 'dn')] as const,
      ),
    ]),
  );

/** PoE2: the effect id picked of a passive with several. */
export const variantPicks = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    overridesNamed(spec, 'VariantOverride').map((pick) => [
      attribute(pick, 'nodeId'),
      attribute(pick, 'effectId'),
    ]),
  );

/** PoE1: the tattoo on a passive. */
export const tattoos = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    overridesNamed(spec, 'Override').map((tattoo) => [
      attribute(tattoo, 'nodeId'),
      attribute(tattoo, 'dn'),
    ]),
  );

/** The effect id picked of each mastery. */
export const masteryPicks = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    [...attribute(spec, 'masteryEffects').matchAll(/\{(\d+),(\d+)\}/gu)].map(
      ([, passive = '', effect = '']) => [passive, effect] as const,
    ),
  );

/** PoE2: the weapon set of each passive that counts for one set alone. */
export const weaponSetPassives = (spec: XmlElement): ReadonlyMap<string, string> =>
  new Map(
    elementsOf(spec)
      .filter(({ name }) => /^WeaponSet\d$/u.test(name))
      .flatMap((set) =>
        numbersOf(attribute(set, 'nodes')).map((id) => [id, set.name.slice(-1)] as const),
      ),
  );
