// @layer unit. S43 R6, R38: what a build keeps of the tree it took from another one.
import { describe, expect, it } from 'vitest';
import { parseBuildXml } from '../builds/build-id.ts';
import { treeSource } from './tree-source.ts';

const BUILD = `<PathOfBuilding2>
  <Build level="90"/>
  <Import lastAccountHash="SomePlayer" lastCharacterHash="SomePlayer"/>
  <Notes>by SomePlayer</Notes>
  <Tree activeSpec="2">
    <Spec title="Early" nodes="1"/>
    <Spec title="Late &amp; &quot;last&quot;" nodes="7,8" treeVersion="1_0">
      <URL>https://example.invalid/SomePlayer</URL>
      <WeaponSet1 nodes="8"/>
      <Sockets><Socket nodeId="7" itemId="3"/><Socket nodeId="9" itemId="0"/></Sockets>
      <Overrides><AttributeOverride strNodes="8" dexNodes="" intNodes=""/></Overrides>
      <Notes><Note nodeId="7">by SomePlayer</Note></Notes>
    </Spec>
  </Tree>
  <Items><Item id="2">a helmet</Item><Item id="3">Rarity: RARE
Maven's &lt;Eye&gt;<ModRange id="1" range="0.5"/></Item></Items>
</PathOfBuilding2>`;

const cut = (xml: string, place: number): string | null => {
  const root = parseBuildXml(xml);
  return root.ok ? treeSource(root.value, place) : root.error;
};

describe('the source of a tree', () => {
  it('holds that tree and its jewels alone, and nothing that names a player', () => {
    const text = cut(BUILD, 2);

    expect(text).toBe(
      '<PathOfBuilding2><Tree><Spec title="Late &amp; &quot;last&quot;" nodes="7,8" treeVersion="1_0">' +
        '<WeaponSet1 nodes="8"></WeaponSet1>' +
        '<Sockets><Socket nodeId="7" itemId="3"></Socket><Socket nodeId="9" itemId="0"></Socket></Sockets>' +
        '<Overrides><AttributeOverride strNodes="8" dexNodes="" intNodes=""></AttributeOverride></Overrides>' +
        '</Spec></Tree><Items><Item id="3">Rarity: RARE\nMaven&apos;s &lt;Eye&gt;</Item></Items></PathOfBuilding2>',
    );
    expect(text).not.toMatch(/Import|Note|SomePlayer/u);
  });

  it('keeps the link of a tree that has no list of passives', () => {
    const old =
      '<PathOfBuilding><Tree><Spec treeVersion="3_6"><URL>link</URL></Spec></Tree></PathOfBuilding>';

    expect(cut(old, 1)).toContain('<URL>link</URL>');
  });

  it('is null for a tree the build has not', () => {
    expect(cut(BUILD, 3)).toBeNull();
  });
});
