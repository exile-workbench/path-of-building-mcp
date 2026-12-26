// What a `load` of one of his characters hands on (S48 R29, D-S48-15, D-S48-16): its class, main skill, level and league, and beside them its name and the code of the held build (R36).
import type { LoadedBuild, LoadedCharacter } from '@exile-workbench/contracts/pob';
import type { PobBuild } from '../builds/build.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { encodeExportCode } from '../save/export.ts';
import type { Prepared } from './prepare.ts';

// `skillName` of engine/lua/facts.lua writes it for what an item or a passive makes explode: the name of no skill.
const EXPLODES = 'From ';

const loadedBuild = (
  { character: { league } }: Prepared,
  { identity, mainSkill }: BuildFacts,
  loadedAtMs: number,
): LoadedBuild => ({
  class: identity.ascendancy === '' ? identity.className : identity.ascendancy,
  mainSkill: mainSkill === null || mainSkill.name.startsWith(EXPLODES) ? null : mainSkill.name,
  level: identity.level,
  ...(league === '' ? {} : { league }),
  loadedAtMs,
});

export const loadedCharacter = (
  prepared: Prepared,
  held: { readonly facts: BuildFacts; readonly build: Pick<PobBuild, 'xml'> },
  loadedAtMs: number,
): LoadedCharacter => ({
  name: prepared.name,
  code: encodeExportCode(held.build.xml),
  baseClass: held.facts.identity.className,
  build: loadedBuild(prepared, held.facts, loadedAtMs),
});
